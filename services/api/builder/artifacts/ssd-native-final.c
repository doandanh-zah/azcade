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

static bool slot_specified(const struct azcade_ssd_expected_slot *slot)
{
    return slot && slot->directory && slot->leaf && slot->identity;
}

static bool same_owner_volume(const struct azcade_ssd_directory *first,
                              const struct azcade_ssd_directory *second)
{
    return first->device == second->device && first->owner == second->owner;
}

static enum azcade_ssd_final_result lock_guard(
    const struct azcade_ssd_expected_slot *guard, int *descriptor)
{
    enum azcade_ssd_final_result result = open_slot(guard, descriptor);
    if (result != AZCADE_SSD_FINAL_OBSERVED) return result;
    if (flock(*descriptor, LOCK_EX | LOCK_NB) != 0)
        return errno == EWOULDBLOCK ? AZCADE_SSD_FINAL_BUSY : AZCADE_SSD_FINAL_IO_FAILED;
    return recheck_slot(guard, false);
}

static enum azcade_ssd_final_result sync_observed(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final, int descriptor)
{
    struct stat actual;
    if (fstat(descriptor, &actual) != 0) return AZCADE_SSD_FINAL_IO_FAILED;
    if (!sealed(&actual) || actual.st_dev != final->identity->st_dev ||
        actual.st_ino != final->identity->st_ino)
        return AZCADE_SSD_FINAL_MISMATCH;
    if (!sync_slot(descriptor) || !sync_slot(final->directory->descriptor))
        return AZCADE_SSD_FINAL_IO_FAILED;
    enum azcade_ssd_final_result result = recheck_slot(final, true);
    return result == AZCADE_SSD_FINAL_OBSERVED ? recheck_slot(guard, false) : result;
}

static enum azcade_ssd_final_result observe_locked(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final, int *descriptor)
{
    enum azcade_ssd_final_result result = open_slot(final, descriptor);
    return result == AZCADE_SSD_FINAL_OBSERVED ? sync_observed(guard, final, *descriptor) : result;
}

enum azcade_ssd_final_result azcade_ssd_final_observe(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final,
    struct azcade_ssd_final_read *observation)
{
    if (!observation) return AZCADE_SSD_FINAL_INVALID;
    *observation = (struct azcade_ssd_final_read){ -1, -1 };
    if (!slot_specified(guard) || !slot_specified(final))
        return AZCADE_SSD_FINAL_INVALID;
    if (!same_owner_volume(guard->directory, final->directory) ||
        guard->identity->st_ino == final->identity->st_ino ||
        final->identity->st_size < 1 ||
        (uint64_t)final->identity->st_size > MAX_SNAPSHOT_BYTES ||
        !sealed(final->identity))
        return AZCADE_SSD_FINAL_MISMATCH;

    enum azcade_ssd_final_result result = lock_guard(guard, &observation->guard_descriptor);
    if (result == AZCADE_SSD_FINAL_OBSERVED)
        result = observe_locked(guard, final, &observation->descriptor);
    if (result != AZCADE_SSD_FINAL_OBSERVED) azcade_ssd_final_release(observation);
    return result;
}

static enum azcade_ssd_final_result copy_stage(
    const struct azcade_ssd_expected_slot *stage, const struct azcade_ssd_directory *directory,
    const char *leaf, uint64_t byte_length, struct stat *copied)
{
    enum azcade_ssd_stage_result result = azcade_ssd_stage_exact(
        stage->directory, stage->leaf, stage->identity, directory, leaf, byte_length, copied);
    switch (result) {
        case AZCADE_SSD_OK: return AZCADE_SSD_FINAL_OBSERVED;
        case AZCADE_SSD_INVALID: return AZCADE_SSD_FINAL_INVALID;
        case AZCADE_SSD_IDENTITY_MISMATCH:
        case AZCADE_SSD_LENGTH_MISMATCH: return AZCADE_SSD_FINAL_MISMATCH;
        case AZCADE_SSD_SLOT_EXISTS: return AZCADE_SSD_FINAL_EXISTS;
        default: return AZCADE_SSD_FINAL_IO_FAILED;
    }
}

static enum azcade_ssd_final_result seal_copy(
    const struct azcade_ssd_expected_slot *copied, struct stat *identity)
{
    int readonly;
    enum azcade_ssd_final_result result = open_slot(copied, &readonly);
    if (result != AZCADE_SSD_FINAL_OBSERVED) return result;

    if (fchmod(readonly, 0400) != 0 ||
        fchflags(readonly, copied->identity->st_flags | UF_IMMUTABLE) != 0 ||
        fstat(readonly, identity) != 0)
        result = AZCADE_SSD_FINAL_IO_FAILED;
    if (close(readonly) != 0) return AZCADE_SSD_FINAL_IO_FAILED;
    return result;
}

enum azcade_ssd_final_result azcade_ssd_final_create(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *stage,
    const struct azcade_ssd_directory *final_directory, const char *final_leaf,
    uint64_t byte_length, struct stat *final_identity,
    struct azcade_ssd_final_read *observation)
{
    if (!observation) return AZCADE_SSD_FINAL_INVALID;
    *observation = (struct azcade_ssd_final_read){ -1, -1 };
    if (!slot_specified(guard) || !slot_specified(stage) || !final_directory ||
        !final_leaf || !final_identity || byte_length < 1 || byte_length > MAX_SNAPSHOT_BYTES)
        return AZCADE_SSD_FINAL_INVALID;
    if (!same_owner_volume(guard->directory, stage->directory) ||
        !same_owner_volume(guard->directory, final_directory) ||
        guard->identity->st_ino == stage->identity->st_ino ||
        stage->identity->st_size != (off_t)byte_length)
        return AZCADE_SSD_FINAL_MISMATCH;

    enum azcade_ssd_final_result result = lock_guard(guard, &observation->guard_descriptor);
    struct stat copied, identity;
    if (result == AZCADE_SSD_FINAL_OBSERVED)
        result = copy_stage(stage, final_directory, final_leaf, byte_length, &copied);
    if (result == AZCADE_SSD_FINAL_OBSERVED) {
        const struct azcade_ssd_expected_slot slot = {final_directory, final_leaf, &copied};
        result = seal_copy(&slot, &identity);
    }
    if (result == AZCADE_SSD_FINAL_OBSERVED) {
        const struct azcade_ssd_expected_slot slot = {final_directory, final_leaf, &identity};
        result = observe_locked(guard, &slot, &observation->descriptor);
    }
    if (result == AZCADE_SSD_FINAL_OBSERVED) result = recheck_slot(stage, false);
    if (result == AZCADE_SSD_FINAL_OBSERVED) *final_identity = identity;
    else azcade_ssd_final_release(observation);
    return result;
}

enum azcade_ssd_final_result azcade_ssd_final_verify(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final,
    azcade_ssd_final_verifier verify, void *context,
    struct azcade_ssd_final_read *observation)
{
    if (!observation) return AZCADE_SSD_FINAL_INVALID;
    if (!verify) {
        *observation = (struct azcade_ssd_final_read){ -1, -1 };
        return AZCADE_SSD_FINAL_INVALID;
    }
    enum azcade_ssd_final_result result = azcade_ssd_final_observe(guard, final, observation);
    if (result != AZCADE_SSD_FINAL_OBSERVED) return result;

    int descriptor = observation->descriptor;
    if (!verify(descriptor, (uint64_t)final->identity->st_size, context) ||
        lseek(descriptor, 0, SEEK_CUR) != final->identity->st_size)
        result = AZCADE_SSD_FINAL_BYTES_REJECTED;
    if (result == AZCADE_SSD_FINAL_OBSERVED) result = sync_observed(guard, final, descriptor);
    if (result == AZCADE_SSD_FINAL_OBSERVED) {
        if (lseek(descriptor, 0, SEEK_SET) == 0) return AZCADE_SSD_FINAL_VERIFIED;
        result = AZCADE_SSD_FINAL_IO_FAILED;
    }
    azcade_ssd_final_release(observation);
    return result;
}
