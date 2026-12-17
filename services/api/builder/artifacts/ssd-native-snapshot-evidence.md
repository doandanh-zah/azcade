# macOS SSD snapshot primitive evidence (#271)

Measured with macOS 26.6 on arm64 and Apple clang 16.0.0. The native probe
ran on a new AES-256 encrypted APFS sparse disk image backed by the
external SSD. APFS ownership was enabled. The unlocked probe used newly
created 0700 directories and 0600 files under umask 077. A detached-image
inspection reported encryption enabled, and a wrong unlock passphrase
was rejected. The disposable image was detached after synthetic readback.
The test used no real APK, shared VM or existing volume configuration.

## Native checks

| Boundary | Synthetic result |
| --- | --- |
| Descriptor-relative lookup | `openat` and `O_NOFOLLOW_ANY` rejected leaf and intermediate symlinks with `ELOOP`. Replacing the source directory path left the pinned directory descriptor attached to the original. |
| Stable regular-file identity | `fstat` and `fstatat(AT_SYMLINK_NOFOLLOW)` checked device, inode, type, owner and link count. Controls rejected a substituted directory entry, a hard link and a FIFO opened without blocking. Incorrect expected device and UID failed the comparison. A same-size mutation changed the observed nanosecond-resolution ctime tuple. |
| Exclusive creation and publication | A second `openat` with `O_CREAT \| O_EXCL` returned `EEXIST`. Across directories in the same image, `renameatx_np` with `RENAME_EXCL \| RENAME_NOFOLLOW_ANY` returned `EEXIST` for an occupied slot and preserved its bytes and inode. The unoccupied final slot accepted the rename. |
| Seal and readback | Mode 0400 plus `UF_IMMUTABLE` denied a new writable open and unlink with `EPERM`. A preexisting writable descriptor still returned one byte written after both controls were in place. The probe had deliberately kept that descriptor open and used the same byte value. |
| Flush requests | On the final read-only descriptor and the affected source and destination directories, both `fsync` and `fcntl(F_FULLFSYNC)` returned zero. The file was re-opened by name and checked against the expected regular-file identity and seal. |

Close every writable descriptor and confirm the prior writer cannot continue
before trusting the seal. File flags and mode cannot revoke already-open
writer handles. Use a read-only worker view even when the filesystem seal
passes. The local macOS `open(2)`, `rename(2)`, `chflags(2)`, `flock(2)`,
`fsync(2)` and `fcntl(2)` pages describe the primitives. Successful
`F_FULLFSYNC` is an observed flush request through the disk-image stack.
These observations include a graceful detach/remount, with physical power
loss and abrupt device removal still untested. This used small fixtures.
Alias classification and a real mount substitution test remain open.

## Writer interruption and exact-slot recovery

A child acquired a nonblocking exclusive `flock` on an independent guard
file and stopped at each checkpoint. At every checkpoint, the parent
opened the same guard separately and was denied while the child lived.
The parent sent `SIGKILL`, confirmed signal death using `waitpid`, and
then reacquired the guard. No stage was marked ready in a ledger.

| Interruption checkpoint | What the replacement process observed |
| --- | --- |
| After last staging write, before close or flush | Assigned staging inode with matching bytes, and assigned final slot absent. Recovery left it staged. |
| After file flush and exclusive move to final, before seal | Assigned final slot and matching bytes, with the seal absent. Recovery enforced the seal only after writer death, then flushed file and directory. |
| After seal, before post-seal flush | Final identity, bytes and seal present. Recovery repeated file and directory flushes. |
| After file and directory flushes, before an observation could be recorded | Final identity, bytes and seal present. Recovery repeated verification and flushes without creating an alternate file. |

After clean detach and authenticated remount, the parent checked the
original final and all three recovered final files, including write and
unlink denial. The merged [bounded byte verifier](ssd-snapshot.ts) returned
`match` for a separate read of the original 27-byte synthetic final.
The expected hash was calculated independently of the file. Repeating
checks after process death establishes same-host recovery behavior. It
leaves durable command fencing, deadline handling, exact-B snapshot copy,
DB observation and lease integration for later work.

## Mounted distinct-UID and backing-path acceptance

This run could not obtain a second effective UID noninteractively. An
operator with an existing unprivileged second account can run the
following using only a separately named disposable synthetic image. Use
the actual proposed access controls for both the mounted image and the
physical backing path. If the parent ignores ownership, evaluate a
separately approved protected backing setup. Keep the existing SSD
settings intact.

1. As the operator, confirm that the image is AES-256 encrypted, that the
   mounted APFS volume enforces ownership, and that the 0700 private
   directory and 0600 synthetic file have no unintended ACL grants
   (`ls -lde`). Record the canary digest and file identity in the private
   operator session. Use a writable-mode 0600 canary for this test so its
   own immutable flag cannot mask a broken permission boundary.
2. In the already authorized distinct account session, or using
   `sudo -u "$other"` from an authenticated operator session, first check
   `id -u` is different from the operator and nonzero. Pass the known
   synthetic directory and file paths as quoted arguments. Attempt
   `ls -la "$private_dir"`, `cat "$canary"`, a write-open with
   `sh -c ': >> "$1"' sh "$canary"`, a new file with
   `touch "$private_dir/new"`, and a same-directory rename with
   `mv "$canary" "$private_dir/renamed"`. Require permission denial on
   each action and operator readback of the unchanged file. A missing
   path or invalid account cannot count as a denial.
3. Detach the synthetic image to avoid a busy mount making an insecure
   path look protected. Record the backing file inode, size and SHA-256
   with the operator. From the second UID, attempt a no-data write-open
   using the same append-open command. Use a verified disposable copy
   in the candidate backing directory for each destructive check.
   Verify that truncation (`sh -c ': > "$1"' sh "$copy"`), an in-place
   overwrite (`dd if=/dev/zero of="$copy" bs=1 count=1 conv=notrunc`),
   sibling rename (`mv "$copy" "$copy.renamed"`), replacement
   (`mv -f "$replacement" "$copy"`) and removal (`rm "$copy"`) are denied. Stop on any success and disqualify the path. Compare
   inode, size and SHA-256 after the denials, then remount the original
   synthetic image and confirm the same canary hash.
4. Keep raw paths, identities and unlock credentials in the operator
   session. Record sanitized outcomes for effective-UID separation,
   mounted access, backing-file denial and remount readback. Keep the
   mounted permission and backing path gates pending until those checks
   pass on the actual pilot host.

This evidence supplies primitives for the inactive adapter. Production
readiness still depends on mounted cross-UID and backing protection,
the approved ledger and the remaining native validation acceptance.
