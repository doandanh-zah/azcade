#include "ssd-native-stage.h"

#include <stdbool.h>
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <unistd.h>

#define MAX_SNAPSHOT_BYTES (128u * 1024u * 1024u)
#define BUFFER_BYTES (64u * 1024u)

static bool valid_leaf(const char *leaf)
{
    return leaf && leaf[0] && !strchr(leaf, '/') &&
           strcmp(leaf, ".") != 0 && strcmp(leaf, "..") != 0;
}

static bool matches_directory(const struct azcade_ssd_directory *directory)
{
    struct stat info;
    return fstat(directory->descriptor, &info) == 0 &&
           S_ISDIR(info.st_mode) && (info.st_mode & 0777) == 0700 &&
           info.st_dev == directory->device && info.st_ino == directory->inode &&
           info.st_uid == directory->owner;
}

static bool same_time(struct timespec observed, struct timespec expected)
{
    return observed.tv_sec == expected.tv_sec && observed.tv_nsec == expected.tv_nsec;
}

static bool matches_file(const struct azcade_ssd_directory *directory,
                         const struct stat *observed, const struct stat *expected)
{
    return S_ISREG(observed->st_mode) && observed->st_dev == directory->device &&
           observed->st_uid == directory->owner && observed->st_nlink == 1 &&
           (observed->st_mode & 0077) == 0 &&
           observed->st_dev == expected->st_dev && observed->st_ino == expected->st_ino &&
           observed->st_mode == expected->st_mode && observed->st_size == expected->st_size &&
           same_time(observed->st_mtimespec, expected->st_mtimespec) &&
           same_time(observed->st_ctimespec, expected->st_ctimespec);
}

static bool matches_entry(const struct azcade_ssd_directory *directory,
                          const char *leaf, const struct stat *expected)
{
    struct stat entry;
    return fstatat(directory->descriptor, leaf, &entry, AT_SYMLINK_NOFOLLOW) == 0 &&
           matches_file(directory, &entry, expected);
}

enum azcade_ssd_stage_result azcade_ssd_open_read(
    const struct azcade_ssd_directory *directory, const char *leaf,
    const struct stat *expected, int *descriptor)
{
    if (!descriptor) return AZCADE_SSD_INVALID;
    *descriptor = -1;
    if (!directory || !expected || !valid_leaf(leaf)) return AZCADE_SSD_INVALID;
    if (!matches_directory(directory) || !matches_entry(directory, leaf, expected))
        return AZCADE_SSD_IDENTITY_MISMATCH;

    int opened = openat(directory->descriptor, leaf,
                        O_RDONLY | O_NONBLOCK | O_NOFOLLOW_ANY | O_CLOEXEC);
    if (opened < 0) return AZCADE_SSD_IO_FAILED;

    struct stat info;
    if (fstat(opened, &info) != 0 || !matches_file(directory, &info, expected) ||
        !matches_entry(directory, leaf, expected)) {
        close(opened);
        return AZCADE_SSD_IDENTITY_MISMATCH;
    }
    *descriptor = opened;
    return AZCADE_SSD_OK;
}

static enum azcade_ssd_stage_result copy_bytes(int source, int output,
                                              uint64_t byte_length)
{
    unsigned char buffer[BUFFER_BYTES];
    uint64_t remaining = byte_length;
    while (remaining != 0) {
        size_t requested = remaining < sizeof(buffer) ? (size_t)remaining : sizeof(buffer);
        ssize_t count;
        do {
            count = read(source, buffer, requested);
        } while (count < 0 && errno == EINTR);
        if (count < 0) return AZCADE_SSD_IO_FAILED;
        if (count == 0) return AZCADE_SSD_LENGTH_MISMATCH;

        size_t written = 0;
        while (written < (size_t)count) {
            ssize_t result = write(output, buffer + written, (size_t)count - written);
            if (result < 0 && errno == EINTR) continue;
            if (result <= 0) return AZCADE_SSD_IO_FAILED;
            written += (size_t)result;
        }
        remaining -= (size_t)count;
    }

    ssize_t extra;
    do {
        extra = read(source, buffer, 1);
    } while (extra < 0 && errno == EINTR);
    if (extra < 0) return AZCADE_SSD_IO_FAILED;
    return extra == 0 ? AZCADE_SSD_OK : AZCADE_SSD_LENGTH_MISMATCH;
}

static enum azcade_ssd_stage_result confirm_stage(
    int input, const struct azcade_ssd_directory *source, const char *source_leaf,
    const struct stat *source_expected, int output,
    const struct azcade_ssd_directory *staging, const char *staging_leaf,
    uint64_t byte_length, struct stat *identity)
{
    struct stat source_info;
    if (fstat(input, &source_info) != 0 || fstat(output, identity) != 0)
        return AZCADE_SSD_IO_FAILED;
    if (!matches_file(source, &source_info, source_expected) ||
        !matches_entry(source, source_leaf, source_expected) ||
        !matches_directory(source) || !matches_directory(staging) ||
        !matches_entry(staging, staging_leaf, identity) ||
        (uint64_t)identity->st_size != byte_length)
        return AZCADE_SSD_IDENTITY_MISMATCH;
    return AZCADE_SSD_OK;
}

static bool sync_stage(int descriptor)
{
    return fsync(descriptor) == 0 && fcntl(descriptor, F_FULLFSYNC) == 0;
}

enum azcade_ssd_stage_result azcade_ssd_stage_exact(
    const struct azcade_ssd_directory *source, const char *source_leaf,
    const struct stat *source_expected,
    const struct azcade_ssd_directory *staging, const char *staging_leaf,
    uint64_t byte_length, struct stat *staged_identity)
{
    if (!source || !staging || !staged_identity || !valid_leaf(staging_leaf) ||
        byte_length == 0 || byte_length > MAX_SNAPSHOT_BYTES)
        return AZCADE_SSD_INVALID;
    if (source->device != staging->device || source->owner != staging->owner ||
        !matches_directory(staging))
        return AZCADE_SSD_IDENTITY_MISMATCH;

    int input;
    enum azcade_ssd_stage_result result =
        azcade_ssd_open_read(source, source_leaf, source_expected, &input);
    if (result != AZCADE_SSD_OK) return result;

    int output = openat(staging->descriptor, staging_leaf,
                        O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW_ANY | O_CLOEXEC, 0600);
    if (output < 0) {
        result = errno == EEXIST ? AZCADE_SSD_SLOT_EXISTS : AZCADE_SSD_IO_FAILED;
        close(input);
        return result;
    }

    struct stat identity;
    result = copy_bytes(input, output, byte_length);
    if (result == AZCADE_SSD_OK &&
        (!sync_stage(output) || !sync_stage(staging->descriptor)))
        result = AZCADE_SSD_IO_FAILED;
    if (result == AZCADE_SSD_OK)
        result = confirm_stage(input, source, source_leaf, source_expected, output,
                               staging, staging_leaf, byte_length, &identity);
    if (close(output) != 0 && result == AZCADE_SSD_OK) result = AZCADE_SSD_IO_FAILED;
    if (close(input) != 0 && result == AZCADE_SSD_OK) result = AZCADE_SSD_IO_FAILED;
    if (result == AZCADE_SSD_OK) *staged_identity = identity;
    return result;
}
