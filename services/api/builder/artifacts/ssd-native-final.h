#ifndef AZCADE_SSD_NATIVE_FINAL_H
#define AZCADE_SSD_NATIVE_FINAL_H

#include "ssd-native-stage.h"

#include <stdbool.h>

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
    AZCADE_SSD_FINAL_EXISTS,
    AZCADE_SSD_FINAL_BYTES_REJECTED,
    AZCADE_SSD_FINAL_VERIFIED,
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

// Create only the preassigned final leaf by copying the verified staging
// inode. The controller must record the authorized write intent, verify the
// stage digest, and establish the same stopped-writer and descriptor-closure
// preconditions as observe. Call only from the dedicated writer process
// without inherited writable handles to the slots or guard. This function
// never forks or hands out its exclusively created writable descriptor.
// After that descriptor closes, set and flush the seal using a read-only
// descriptor. Return its pinned identity and a fresh read-only handle under
// the same lock. The caller independently verifies exact length and digest
// on that handle before any authoritative follow-up. Keep the lock until
// verification and follow-up finish.
// On failure, outputs contain no handles and any possible final write stays
// charged. Never retry by creating an alternative leaf or recopying from the
// original source. Existing entries require exact-identity reconciliation.
//
enum azcade_ssd_final_result azcade_ssd_final_create(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *stage,
    const struct azcade_ssd_directory *final_directory, const char *final_leaf,
    uint64_t byte_length, struct stat *final_identity,
    struct azcade_ssd_final_read *observation);

// Run a trusted synchronous exact-length/SHA-256 verifier on the borrowed
// descriptor while the pinned guard is held. The verifier reads sequentially
// through EOF, using the digest established by the private command. It must
// finish before returning and must not close, retain, write or reposition the
// descriptor. The controller still owns authorize/stop/deadline requirements
// from observe. A callback cannot grant durable authority or readiness.
//
// On VERIFIED the caller owns both descriptors, with the read-only descriptor
// rewound for later use. Keep the guard through any later trusted follow-up.
// Failure returns neither descriptor.
typedef bool (*azcade_ssd_final_verifier)(int descriptor, uint64_t byte_length, void *context);

enum azcade_ssd_final_result azcade_ssd_final_verify(
    const struct azcade_ssd_expected_slot *guard,
    const struct azcade_ssd_expected_slot *final,
    azcade_ssd_final_verifier verify, void *context,
    struct azcade_ssd_final_read *observation);

void azcade_ssd_final_release(struct azcade_ssd_final_read *observation);

#endif
