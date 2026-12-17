#ifndef AZCADE_SSD_NATIVE_STAGE_H
#define AZCADE_SSD_NATIVE_STAGE_H

#include <stdint.h>
#include <sys/stat.h>

// Inactive macOS primitives. The caller owns the descriptors and must
// authorize the volume, source and durable assigned slot before any write.
struct azcade_ssd_directory {
    int descriptor;
    dev_t device;
    ino_t inode;
    uid_t owner;
};

enum azcade_ssd_stage_result {
    AZCADE_SSD_OK,
    AZCADE_SSD_INVALID,
    AZCADE_SSD_IDENTITY_MISMATCH,
    AZCADE_SSD_SLOT_EXISTS,
    AZCADE_SSD_LENGTH_MISMATCH,
    AZCADE_SSD_IO_FAILED,
};

// Open a private regular file by its pinned directory and one leaf name.
// The expected identity comes from an earlier stat or a successful stage.
// On success the caller owns the read-only descriptor at offset zero.
enum azcade_ssd_stage_result azcade_ssd_open_read(
    const struct azcade_ssd_directory *directory, const char *leaf,
    const struct stat *expected, int *descriptor);

// Create exactly the assigned staging slot and close the writer before
// returning. Any slot possibly created on failure stays reserved for external
// reconciliation. The caller must independently verify the staged digest
// (for example with ssd-snapshot.ts) from the matching read-only descriptor.
// Final publication, sealing, cross-process fencing, deadlines, host/ACL
// acceptance and readiness are outside this primitive.
enum azcade_ssd_stage_result azcade_ssd_stage_exact(
    const struct azcade_ssd_directory *source, const char *source_leaf,
    const struct stat *source_expected,
    const struct azcade_ssd_directory *staging, const char *staging_leaf,
    uint64_t byte_length, struct stat *staged_identity);

#endif
