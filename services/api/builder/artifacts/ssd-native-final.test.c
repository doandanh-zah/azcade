// Synthetic macOS test. Compile this file with ssd-native-final.c and
// ssd-native-stage.c using clang -std=c17 -D_DARWIN_C_SOURCE -Wall -Wextra
// -Werror. Keep the executable, record and TMPDIR on SSD. Run with a new
// disposable APFS root and a new record path. After remount, pass a verifier
// executable as the third argument, followed by any verifier arguments.
#include "ssd-native-final.h"

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/wait.h>
#include <unistd.h>

struct fixture_record {
    struct stat guard;
    struct stat final;
};

static pid_t owned_child;

static void check(bool condition, const char *label)
{
    if (!condition) {
        perror(label);
        if (owned_child > 0) {
            kill(owned_child, SIGKILL);
            waitpid(owned_child, NULL, 0);
        }
        exit(1);
    }
}

static struct stat entry(int directory, const char *name)
{
    struct stat status;
    check(fstatat(directory, name, &status, AT_SYMLINK_NOFOLLOW) == 0, "synthetic entry");
    return status;
}

static struct azcade_ssd_directory pin(int root, const char *name)
{
    int handle = openat(root, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
    struct stat status;
    check(handle >= 0 && fstat(handle, &status) == 0, "pin synthetic directory");
    return (struct azcade_ssd_directory){handle, status.st_dev, status.st_ino, status.st_uid};
}

static int create_file(int directory, const char *name, const char *bytes)
{
    int handle = openat(directory, name, O_RDWR | O_CREAT | O_EXCL | O_NOFOLLOW_ANY | O_CLOEXEC, 0600);
    if (handle >= 0) check(write(handle, bytes, strlen(bytes)) == (ssize_t)strlen(bytes), "fixture write");
    return handle;
}

static void expect_closed(struct azcade_ssd_final_read observation)
{
    check(observation.descriptor == -1 && observation.guard_descriptor == -1, "no descriptors on failure");
}

static void exercise_busy(struct azcade_ssd_expected_slot *guard,
                          struct azcade_ssd_expected_slot *final)
{
    int writer = create_file(final->directory->descriptor, "sealed", "zanary");
    check(writer >= 0, "fixture final writer");
    int ready[2], resume[2];
    check(pipe(ready) == 0 && pipe(resume) == 0, "writer checkpoints");
    pid_t child = fork();
    check(child >= 0, "fork writer");
    if (child == 0) {
        close(ready[0]);
        close(resume[1]);
        int lock = openat(guard->directory->descriptor, guard->leaf, O_RDWR | O_NOFOLLOW_ANY | O_CLOEXEC);
        check(lock >= 0 && flock(lock, LOCK_EX | LOCK_NB) == 0, "writer guard");
        check(write(ready[1], "!", 1) == 1, "writer acquired lock");
        char checkpoint;
        check(read(resume[0], &checkpoint, 1) == 1, "wait for synthetic seal");
        check(pwrite(writer, "c", 1, 0) == 1, "held descriptor remains writable");
        check(write(ready[1], "!", 1) == 1, "writer changed bytes after seal");
        pause();
        _exit(1);
    }

    owned_child = child;
    close(ready[1]);
    close(resume[0]);
    char checkpoint;
    check(read(ready[0], &checkpoint, 1) == 1, "wait for writer guard");
    check(fchmod(writer, 0400) == 0 && fchflags(writer, UF_IMMUTABLE) == 0 &&
          close(writer) == 0, "synthetic seal fixture created with old writer still held");
    struct stat before_write = entry(final->directory->descriptor, final->leaf);
    final->identity = &before_write;
    struct azcade_ssd_final_read observation;
    check(azcade_ssd_final_observe(guard, final, &observation) == AZCADE_SSD_FINAL_BUSY,
          "reader denied while writer holds guard");
    expect_closed(observation);
    check(write(resume[1], "!", 1) == 1 && close(resume[1]) == 0 &&
          read(ready[0], &checkpoint, 1) == 1 && close(ready[0]) == 0, "held descriptor mutated bytes");
    int status;
    check(kill(child, SIGKILL) == 0, "stop owned writer");
    pid_t stopped = waitpid(child, &status, 0);
    if (stopped == child) owned_child = 0;
    check(stopped == child && WIFSIGNALED(status) && WTERMSIG(status) == SIGKILL,
          "confirmed old writer death");
    check(azcade_ssd_final_observe(guard, final, &observation) == AZCADE_SSD_FINAL_MISMATCH,
          "stale final identity rejected after mutation");
    expect_closed(observation);
    final->identity = NULL;
}

static struct stat exercise_creation(const struct azcade_ssd_expected_slot *guard,
                                    const struct azcade_ssd_directory *staging,
                                    const struct azcade_ssd_directory *finals)
{
    int stage_file = create_file(staging->descriptor, "stage", "canary");
    check(stage_file >= 0 && close(stage_file) == 0, "close synthetic stage writer");
    struct stat expected = entry(staging->descriptor, "stage");
    struct azcade_ssd_expected_slot stage = {staging, "stage", &expected};
    struct stat created;
    struct azcade_ssd_final_read observation, competing;
    check(azcade_ssd_final_create(guard, &stage, finals, "created", 6, &created, &observation) ==
          AZCADE_SSD_FINAL_OBSERVED, "create and seal assigned snapshot");
    check(created.st_ino != expected.st_ino && created.st_nlink == 1 &&
          (created.st_mode & 07777) == 0400 && (created.st_flags & UF_IMMUTABLE) != 0,
          "independent sealed final inode");
    int writer = openat(finals->descriptor, "created", O_WRONLY | O_NOFOLLOW_ANY);
    check(writer == -1 && (errno == EPERM || errno == EACCES), "fresh write-open denied");
    check(azcade_ssd_final_create(guard, &stage, finals, "competing", 6, &created, &competing) ==
          AZCADE_SSD_FINAL_BUSY, "guard blocks concurrent creator");
    expect_closed(competing);
    struct stat absent;
    check(fstatat(finals->descriptor, "competing", &absent, AT_SYMLINK_NOFOLLOW) == -1 &&
          errno == ENOENT, "busy call leaves no slot");
    azcade_ssd_final_release(&observation);
    check(azcade_ssd_final_create(guard, &stage, finals, "created", 6, &created, &competing) ==
          AZCADE_SSD_FINAL_EXISTS, "create retry never replaces sealed inode");
    expect_closed(competing);
    check(entry(finals->descriptor, "created").st_ino == created.st_ino, "sealed inode unchanged");

    int partial = create_file(finals->descriptor, "partial", "can");
    check(partial >= 0 && close(partial) == 0, "simulate interrupted write leftover");
    struct stat orphan = entry(finals->descriptor, "partial");
    check(azcade_ssd_final_create(guard, &stage, finals, "partial", 6, &created, &competing) ==
          AZCADE_SSD_FINAL_EXISTS, "partial slot requires reconciliation");
    expect_closed(competing);
    check(entry(finals->descriptor, "partial").st_ino == orphan.st_ino &&
          entry(finals->descriptor, "partial").st_size == 3, "partial untouched");
    int verified_stage = -1;
    check(azcade_ssd_open_read(staging, "stage", &expected, &verified_stage) == AZCADE_SSD_OK &&
          close(verified_stage) == 0, "staging identity and metadata retained");

    check(renameat(staging->descriptor, "stage", staging->descriptor, "prior") == 0,
          "move synthetic stage");
    stage_file = create_file(staging->descriptor, "stage", "canary");
    check(stage_file >= 0 && close(stage_file) == 0, "replace synthetic stage name");
    check(azcade_ssd_final_create(guard, &stage, finals, "wrong-stage", 6, &created, &competing) ==
          AZCADE_SSD_FINAL_MISMATCH, "stale staging inode rejected");
    expect_closed(competing);
    check(fstatat(finals->descriptor, "wrong-stage", &absent, AT_SYMLINK_NOFOLLOW) == -1 &&
          errno == ENOENT, "stale stage creates no slot");
    return created;
}

struct verification_case {
    const struct azcade_ssd_expected_slot *guard;
    const struct azcade_ssd_expected_slot *final;
    char **command;
    bool replace_guard;
};

static bool verify_fixture(int descriptor, uint64_t length, void *context)
{
    struct verification_case *test = context;
    struct azcade_ssd_final_read contender;
    check(length == 6, "expected length reaches verifier");
    check(azcade_ssd_final_observe(test->guard, test->final, &contender) == AZCADE_SSD_FINAL_BUSY,
          "another observer cannot lock during independent verification");
    expect_closed(contender);
    if (test->replace_guard) {
        int directory = test->guard->directory->descriptor;
        check(renameat(directory, test->guard->leaf, directory, "displaced-guard") == 0,
              "uncoordinated guard swap");
        int replacement = create_file(directory, test->guard->leaf, "");
        check(replacement >= 0 && close(replacement) == 0, "replacement guard inode");
    }
    if (!test->command) {
        char bytes[7];
        return read(descriptor, bytes, sizeof bytes) == 6 &&
               memcmp(bytes, "canary", 6) == 0 && read(descriptor, bytes, 1) == 0;
    }
    pid_t child = fork();
    check(child >= 0, "fork independent verifier");
    if (child == 0) {
        check(dup2(descriptor, STDIN_FILENO) == STDIN_FILENO, "readback stdin");
        execv(test->command[0], test->command);
        _exit(1);
    }
    int status;
    return waitpid(child, &status, 0) == child && WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

static bool reject_fixture(int descriptor, uint64_t length, void *context)
{
    check(descriptor >= 0 && length == 6 && context == NULL, "valid input to rejecting verifier");
    return false;
}

static bool claim_without_reading(int descriptor, uint64_t length, void *context)
{
    check(descriptor >= 0 && length == 6 && context == NULL, "valid input to incomplete verifier");
    return true;
}

int main(int argc, char **argv)
{
    check(argc >= 3, "disposable APFS root and fixture record arguments");
    umask(077);
    int root = open(argv[1], O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
    check(root >= 0, "open synthetic root");
    if (argc == 3) {
        check(mkdirat(root, "guards", 0700) == 0 && mkdirat(root, "finals", 0700) == 0, "new fixture dirs");
    }
    struct azcade_ssd_directory guards = pin(root, "guards");
    struct azcade_ssd_directory finals = pin(root, "finals");
    struct fixture_record record;
    struct azcade_ssd_expected_slot guard = { &guards, "guard", &record.guard };
    struct azcade_ssd_expected_slot final = { &finals, "sealed", &record.final };
    if (argc == 3) {
        int handle = create_file(guards.descriptor, "guard", "");
        check(handle >= 0 && close(handle) == 0, "create lock fixture");
        record.guard = entry(guards.descriptor, "guard");
        exercise_busy(&guard, &final);
        record.final = entry(finals.descriptor, "sealed");
        final.identity = &record.final;
        struct azcade_ssd_final_read rejected;
        struct azcade_ssd_expected_slot wrong = final;
        wrong.leaf = "unsealed";
        handle = create_file(finals.descriptor, wrong.leaf, "canary");
        check(handle >= 0 && fchmod(handle, 0400) == 0 && close(handle) == 0, "unsealed mode-only fixture");
        check(azcade_ssd_final_observe(&guard, &wrong, &rejected) == AZCADE_SSD_FINAL_MISMATCH,
              "occupied slot with different inode rejected");
        expect_closed(rejected);
        struct stat mode_only = entry(finals.descriptor, wrong.leaf);
        wrong.identity = &mode_only;
        check(azcade_ssd_final_observe(&guard, &wrong, &rejected) == AZCADE_SSD_FINAL_MISMATCH,
              "mode alone rejected");
        expect_closed(rejected);
        mode_only.st_flags |= UF_IMMUTABLE;
        check(azcade_ssd_final_observe(&guard, &wrong, &rejected) == AZCADE_SSD_FINAL_MISMATCH,
              "asserted flag without matching filesystem seal rejected");
        expect_closed(rejected);
        struct stat other_guard = record.guard;
        other_guard.st_ino ^= 1;
        struct azcade_ssd_expected_slot wrong_guard = guard;
        wrong_guard.identity = &other_guard;
        check(azcade_ssd_final_observe(&wrong_guard, &final, &rejected) == AZCADE_SSD_FINAL_MISMATCH,
              "unexpected guard inode rejected");
        expect_closed(rejected);
        struct azcade_ssd_directory foreign = finals;
        foreign.device ^= 1;
        wrong = final;
        wrong.directory = &foreign;
        check(azcade_ssd_final_observe(&guard, &wrong, &rejected) == AZCADE_SSD_FINAL_MISMATCH,
              "foreign device rejected");
        expect_closed(rejected);

        check(mkdirat(root, "staging", 0700) == 0, "new staging directory");
        struct azcade_ssd_directory staging = pin(root, "staging");
        record.final = exercise_creation(&guard, &staging, &finals);
        check(close(staging.descriptor) == 0, "close staging directory");
        handle = open(argv[2], O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW_ANY | O_CLOEXEC, 0600);
        check(handle >= 0 && write(handle, &record, sizeof record) == sizeof record &&
              close(handle) == 0, "save authorized fixture metadata");
    } else {
        int handle = open(argv[2], O_RDONLY | O_NOFOLLOW_ANY | O_CLOEXEC);
        check(handle >= 0 && read(handle, &record, sizeof record) == sizeof record &&
              close(handle) == 0, "load original fixture metadata");
    }

    final.leaf = "created";
    struct azcade_ssd_final_read observation, competitor;
    check(azcade_ssd_final_verify(&guard, &final, reject_fixture, NULL, &observation) ==
          AZCADE_SSD_FINAL_BYTES_REJECTED, "failed independent verifier releases handles");
    expect_closed(observation);
    check(azcade_ssd_final_verify(&guard, &final, claim_without_reading, NULL, &observation) ==
          AZCADE_SSD_FINAL_BYTES_REJECTED, "unconsumed descriptor cannot pass");
    expect_closed(observation);
    struct verification_case verification = {
        .guard = &guard, .final = &final, .command = argc > 3 ? &argv[3] : NULL,
    };
    check(azcade_ssd_final_verify(&guard, &final, verify_fixture, &verification, &observation) ==
          AZCADE_SSD_FINAL_VERIFIED, "verify locked exact final and sync");
    check((fcntl(observation.descriptor, F_GETFL) & O_ACCMODE) == O_RDONLY &&
          lseek(observation.descriptor, 0, SEEK_CUR) == 0, "fresh read-only final descriptor");
    check(azcade_ssd_final_observe(&guard, &final, &competitor) == AZCADE_SSD_FINAL_BUSY,
          "guard retained after independent verification");
    expect_closed(competitor);
    azcade_ssd_final_release(&observation);
    expect_closed(observation);
    check(azcade_ssd_final_observe(&guard, &final, &observation) == AZCADE_SSD_FINAL_OBSERVED,
          "release permits next observation");
    azcade_ssd_final_release(&observation);
    if (argc > 3) {
        verification.replace_guard = true;
        verification.command = NULL;
        check(azcade_ssd_final_verify(&guard, &final, verify_fixture, &verification, &observation) ==
              AZCADE_SSD_FINAL_MISMATCH, "guard name changed during verification");
        expect_closed(observation);
    }
    check(close(guards.descriptor) == 0 && close(finals.descriptor) == 0 && close(root) == 0, "close dirs");
    puts("native final observation controls passed");
}
