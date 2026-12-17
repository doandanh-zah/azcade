// Synthetic macOS test only. Build with clang -std=c17 -D_DARWIN_C_SOURCE
// -Wall -Wextra -Werror ssd-native-stage.c ssd-native-stage.test.c,
// with the executable and TMPDIR on SSD. Pass a disposable SSD-backed APFS
// mount that contains neither "source" nor "staging".
#include "ssd-native-stage.h"

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

static void expect(bool condition, const char *label)
{
    if (!condition) {
        fprintf(stderr, "%s failed (errno %d)\n", label, errno);
        exit(1);
    }
}

static struct stat entry(const struct azcade_ssd_directory *directory, const char *name)
{
    struct stat status;
    expect(fstatat(directory->descriptor, name, &status, AT_SYMLINK_NOFOLLOW) == 0,
           "synthetic entry");
    return status;
}

static struct azcade_ssd_directory pin(int root, const char *name)
{
    expect(mkdirat(root, name, 0700) == 0, "new fixture directory");
    int handle = openat(root, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
    struct stat status;
    expect(handle >= 0 && fstat(handle, &status) == 0, "pin directory");
    return (struct azcade_ssd_directory){
        .descriptor = handle, .device = status.st_dev, .inode = status.st_ino, .owner = status.st_uid,
    };
}

static struct stat fixture(const struct azcade_ssd_directory *directory, const char *name)
{
    int handle = openat(directory->descriptor, name, O_WRONLY | O_EXCL | O_CREAT, 0600);
    expect(handle >= 0 && write(handle, "canary", 6) == 6 && close(handle) == 0,
           "write fixture");
    return entry(directory, name);
}

static void crash_and_retry(const struct azcade_ssd_directory *source,
                            const struct azcade_ssd_directory *staging,
                            const struct stat *source_identity)
{
    int notice[2];
    expect(pipe(notice) == 0, "checkpoint pipe");
    pid_t child = fork();
    expect(child >= 0, "fork");
    if (child == 0) {
        close(notice[0]);
        struct stat result;
        expect(azcade_ssd_stage_exact(source, "input", source_identity, staging,
                                      "interrupted", 6, &result) == AZCADE_SSD_OK,
               "child completes filesystem effects");
        expect(write(notice[1], "!", 1) == 1, "notify parent before end of operation");
        pause();
        _exit(1);
    }

    close(notice[1]);
    char checkpoint;
    expect(read(notice[0], &checkpoint, 1) == 1 && close(notice[0]) == 0, "wait checkpoint");
    int status;
    expect(kill(child, SIGKILL) == 0 && waitpid(child, &status, 0) == child &&
           WIFSIGNALED(status) && WTERMSIG(status) == SIGKILL, "confirm process death");
    struct stat previous = entry(staging, "interrupted");
    struct stat ignored;
    expect(azcade_ssd_stage_exact(source, "input", source_identity, staging,
                                  "interrupted", 6, &ignored) == AZCADE_SSD_SLOT_EXISTS,
           "retry preserves assigned slot");
    int readback;
    expect(azcade_ssd_open_read(staging, "interrupted", &previous, &readback) == AZCADE_SSD_OK,
           "readonly reopen of interrupted slot");
    char bytes[7];
    expect(read(readback, bytes, sizeof bytes) == 6 && memcmp(bytes, "canary", 6) == 0,
           "read back exact interrupted slot");
    expect(close(readback) == 0, "close readback");
}

int main(int argc, char **argv)
{
    expect(argc == 2, "disposable synthetic root argument");
    umask(077);
    int root = open(argv[1], O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
    expect(root >= 0, "open disposable root");

    struct azcade_ssd_directory source = pin(root, "source");
    struct azcade_ssd_directory staging = pin(root, "staging");
    struct stat original = fixture(&source, "input");
    struct stat stored;
    expect(azcade_ssd_stage_exact(&source, "input", &original, &staging, "complete", 6,
                                  &stored) == AZCADE_SSD_OK, "exact staged");
    expect(azcade_ssd_stage_exact(&source, "input", &original, &staging, "overflow", 5,
                                  &stored) == AZCADE_SSD_LENGTH_MISMATCH, "extra byte refused");
    expect(entry(&staging, "overflow").st_size == 5, "extra byte never written");
    expect(azcade_ssd_stage_exact(&source, "input", &original, &staging, "short", 7,
                                  &stored) == AZCADE_SSD_LENGTH_MISMATCH, "early EOF refused");
    expect(entry(&staging, "short").st_size == 6, "short slot retained");

    expect(symlinkat("input", source.descriptor, "symbolic") == 0, "create source symlink");
    int opened;
    expect(azcade_ssd_open_read(&source, "symbolic", &original, &opened) ==
           AZCADE_SSD_IDENTITY_MISMATCH && opened == -1, "source symlink refused");
    expect(symlinkat("complete", staging.descriptor, "symbolic") == 0, "create slot symlink");
    expect(azcade_ssd_stage_exact(&source, "input", &original, &staging, "symbolic", 6,
                                  &stored) != AZCADE_SSD_OK, "staging symlink refused");
    expect(entry(&staging, "complete").st_ino == stored.st_ino, "existing slot preserved");
    expect(linkat(source.descriptor, "input", source.descriptor, "linked", 0) == 0, "create hard link");
    expect(azcade_ssd_open_read(&source, "input", &original, &opened) ==
           AZCADE_SSD_IDENTITY_MISMATCH, "multiply linked input refused");
    expect(unlinkat(source.descriptor, "linked", 0) == 0, "remove synthetic hard link");
    original = entry(&source, "input");
    expect(mkfifoat(source.descriptor, "pipe", 0600) == 0, "create FIFO");
    struct stat fifo = entry(&source, "pipe");
    expect(azcade_ssd_open_read(&source, "pipe", &fifo, &opened) ==
           AZCADE_SSD_IDENTITY_MISMATCH, "special file refused");

    expect(renameat(source.descriptor, "input", source.descriptor, "displaced") == 0,
           "remove original name");
    struct stat substitute = fixture(&source, "input");
    expect(azcade_ssd_open_read(&source, "input", &original, &opened) ==
           AZCADE_SSD_IDENTITY_MISMATCH, "source name swapped");
    expect(renameat(root, "source", root, "pinned") == 0, "move pinned source directory");
    struct azcade_ssd_directory replacement = pin(root, "source");
    fixture(&replacement, "input");
    expect(azcade_ssd_open_read(&source, "input", &substitute, &opened) == AZCADE_SSD_OK &&
           close(opened) == 0, "read remains pinned to original directory");
    struct azcade_ssd_directory wrong = source;
    wrong.descriptor = replacement.descriptor;
    expect(azcade_ssd_open_read(&wrong, "input", &substitute, &opened) ==
           AZCADE_SSD_IDENTITY_MISMATCH, "reject substituted directory descriptor");
    expect(azcade_ssd_open_read(&source, "../input", &substitute, &opened) ==
           AZCADE_SSD_INVALID, "reject non-leaf name");
    crash_and_retry(&source, &staging, &substitute);

    const uint64_t max = 128u * 1024u * 1024u;
    int large = openat(source.descriptor, "large", O_WRONLY | O_EXCL | O_CREAT, 0600);
    expect(large >= 0 && ftruncate(large, (off_t)max) == 0 && close(large) == 0,
           "create maximum synthetic source");
    struct stat large_identity = entry(&source, "large");
    expect(azcade_ssd_stage_exact(&source, "large", &large_identity, &staging, "invalid", max + 1,
                                  &stored) == AZCADE_SSD_INVALID, "declared size above global limit");
    expect(fstatat(staging.descriptor, "invalid", &stored, AT_SYMLINK_NOFOLLOW) == -1 &&
           errno == ENOENT, "no slot above global limit");
    expect(azcade_ssd_stage_exact(&source, "large", &large_identity, &staging, "max", max,
                                  &stored) == AZCADE_SSD_OK &&
           (uint64_t)stored.st_size == max, "stage maximum synthetic source");
    large = openat(source.descriptor, "large", O_WRONLY | O_NOFOLLOW_ANY);
    expect(large >= 0 && ftruncate(large, (off_t)(max + 1)) == 0 && close(large) == 0,
           "extend source by one byte");
    large_identity = entry(&source, "large");
    expect(azcade_ssd_stage_exact(&source, "large", &large_identity, &staging,
                                  "max-overflow", max, &stored) == AZCADE_SSD_LENGTH_MISMATCH,
           "maximum plus one source byte rejected");
    expect((uint64_t)entry(&staging, "max-overflow").st_size == max,
           "maximum staging size never exceeded");
    expect(close(replacement.descriptor) == 0 && close(source.descriptor) == 0 &&
           close(staging.descriptor) == 0 && close(root) == 0, "close fixture directories");
    puts("native staging controls passed");
}
