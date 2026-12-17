#include "ssd-native-final.h"

#include <stdbool.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/file.h>
#include <unistd.h>

#define MAX_SNAPSHOT_BYTES (128u * 1024u * 1024u)

static enum azcade_ssd_final_result open_slot(
    const struct azcade_ssd_expected_slot *slot, int *descriptor)
{
    enum azcade_ssd_stage_result result =
        azcade_ssd_open_read(slot->directory, slot->leaf, slot->identity, descriptor);
    switch (result) {
        case AZCADE_SSD_OK: return AZCADE_SSD_FINAL_OBSERVED;
        case AZCADE_SSD_INVALID: return AZCADE_SSD_FINAL_INVALID;
        case AZCADE_SSD_IDENTITY_MISMATCH: return AZCADE_SSD_FINAL_MISMATCH;
        default: return AZCADE_SSD_FINAL_IO_FAILED;
    }
}

static bool sealed(const struct stat *identity)
{
    return (identity->st_mode & 07777) == 0400 &&
           (identity->st_flags & UF_IMMUTABLE) != 0;
}

static enum azcade_ssd_final_result recheck_slot(
    const struct azcade_ssd_expected_slot *slot, bool require_seal)
{
    int checked;
    enum azcade_ssd_final_result result = open_slot(slot, &checked);
    if (result != AZCADE_SSD_FINAL_OBSERVED) return result;
    if (require_seal) {
        struct stat actual;
        if (fstat(checked, &actual) != 0)
            result = AZCADE_SSD_FINAL_IO_FAILED;
        else if (!sealed(&actual))
            result = AZCADE_SSD_FINAL_MISMATCH;
    }
    if (close(checked) != 0) return AZCADE_SSD_FINAL_IO_FAILED;
    return result;
}

static bool sync_slot(int descriptor)
{
    return fsync(descriptor) == 0 && fcntl(descriptor, F_FULLFSYNC) == 0;
}

void azcade_ssd_final_release(struct azcade_ssd_final_read *observation)
{
    if (observation->descriptor >= 0) close(observation->descriptor);
    if (observation->guard_descriptor >= 0) close(observation->guard_descriptor);
    *observation = (struct azcade_ssd_final_read){ -1, -1 };
}

enum azcade_ssd_final_result azcade_ssd_final_observe(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final,
    struct azcade_ssd_final_read *observation)
{
    if (!observation) return AZCADE_SSD_FINAL_INVALID;
    *observation = (struct azcade_ssd_final_read){ -1, -1 };
    if (!guard || !final || !guard->directory || !final->directory ||
        !guard->identity || !final->identity)
        return AZCADE_SSD_FINAL_INVALID;
    if (guard->directory->device != final->directory->device ||
        guard->directory->owner != final->directory->owner ||
        guard->identity->st_ino == final->identity->st_ino ||
        final->identity->st_size < 1 ||
        (uint64_t)final->identity->st_size > MAX_SNAPSHOT_BYTES ||
        !sealed(final->identity))
        return AZCADE_SSD_FINAL_MISMATCH;

    enum azcade_ssd_final_result result = open_slot(guard, &observation->guard_descriptor);
    if (result != AZCADE_SSD_FINAL_OBSERVED) return result;

    if (flock(observation->guard_descriptor, LOCK_EX | LOCK_NB) != 0) {
        result = errno == EWOULDBLOCK ? AZCADE_SSD_FINAL_BUSY : AZCADE_SSD_FINAL_IO_FAILED;
    } else {
        result = recheck_slot(guard, false);
    }
    if (result == AZCADE_SSD_FINAL_OBSERVED) result = open_slot(final, &observation->descriptor);

    struct stat actual;
    if (result == AZCADE_SSD_FINAL_OBSERVED) {
        if (fstat(observation->descriptor, &actual) != 0)
            result = AZCADE_SSD_FINAL_IO_FAILED;
        else if (!sealed(&actual))
            result = AZCADE_SSD_FINAL_MISMATCH;
        else if (!sync_slot(observation->descriptor) || !sync_slot(final->directory->descriptor))
            result = AZCADE_SSD_FINAL_IO_FAILED;
        else
            result = recheck_slot(final, true);
    }
    if (result == AZCADE_SSD_FINAL_OBSERVED) result = recheck_slot(guard, false);
    if (result != AZCADE_SSD_FINAL_OBSERVED) azcade_ssd_final_release(observation);
    return result;
}
