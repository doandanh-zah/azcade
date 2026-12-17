#ifndef AZCADE_SSD_NATIVE_FINAL_H
#define AZCADE_SSD_NATIVE_FINAL_H

#include "ssd-native-stage.h"

struct azcade_ssd_expected_slot {
    const struct azcade_ssd_directory *directory;
    const char *leaf;
    const struct stat *identity;
};

struct azcade_ssd_final_read {
    int descriptor;
    int guard_descriptor;
};

enum azcade_ssd_final_result {
    AZCADE_SSD_FINAL_OBSERVED,
    AZCADE_SSD_FINAL_INVALID,
    AZCADE_SSD_FINAL_MISMATCH,
    AZCADE_SSD_FINAL_BUSY,
    AZCADE_SSD_FINAL_IO_FAILED,
};

// Inspect and flush an existing final slot. Guard and final identities must
// come from the authorized command on the approved volume. A guard is a
// dedicated private regular file, with all cooperating writers opening it
// independently and holding its exclusive flock until no writer can continue.
// The controller must separately confirm previous writers stopped and all
// writable handles closed. A lock alone cannot detect a nonparticipating
// writer, and a mode/flag seal cannot revoke an existing writable descriptor.
//
// On OBSERVED the caller owns the read-only final descriptor at offset zero
// and its locked guard. Keep the guard through independent byte verification
// and any later authoritative observation, then release both once. Failure
// leaves both output descriptors set to -1. This primitive never creates,
// replaces, seals, recovers from source or authorizes readiness.
enum azcade_ssd_final_result azcade_ssd_final_observe(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final,
    struct azcade_ssd_final_read *observation);

void azcade_ssd_final_release(struct azcade_ssd_final_read *observation);

#endif
