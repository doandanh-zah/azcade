import java.io.BufferedInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/** Independent streaming ZIP bounds guard that counts actual decoded bytes, never trusting headers. */
class ZipBoundsGuard {
    private static void reject(String code, int exitCode) {
        System.out.println("REJECT:" + code);
        System.exit(exitCode);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >>> 4) & 0xf, 16));
            sb.append(Character.forDigit(b & 0xf, 16));
        }
        return sb.toString();
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 5) {
            System.err.println("usage: ZipBoundsGuard <path> <maxFileBytes> <maxEntries> <maxEntryBytes> <maxDecodedBytes> [expectedSha256]");
            System.exit(1);
        }
        File file = new File(args[0]);
        long maxFileBytes = Long.parseLong(args[1]);
        long maxEntries = Long.parseLong(args[2]);
        long maxEntryBytes = Long.parseLong(args[3]);
        long maxDecodedBytes = Long.parseLong(args[4]);
        String expectedSha256 = args.length >= 6 ? args[5].trim().toLowerCase(Locale.ROOT) : "";

        long statLen = file.length();
        if (statLen <= 0) reject("INVALID_ZIP", 2);
        if (statLen > maxFileBytes) reject("FILE_TOO_LARGE", 2);

        byte[] buf = new byte[65536];
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        long rawBytes = 0;
        try (FileInputStream fis = new FileInputStream(file)) {
            int n;
            while ((n = fis.read(buf)) != -1) {
                rawBytes += n;
                if (rawBytes > maxFileBytes) reject("FILE_TOO_LARGE", 2);
                sha.update(buf, 0, n);
            }
        }
        if (rawBytes <= 0) reject("INVALID_ZIP", 2);
        String actualSha256 = toHex(sha.digest());
        if (!expectedSha256.isEmpty() && !expectedSha256.equals(actualSha256)) {
            reject("HASH_MISMATCH", 3);
        }

        long entries = 0;
        long totalDecoded = 0;
        long maxObservedEntry = 0;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(file), 65536))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                entries++;
                if (entries > maxEntries) reject("TOO_MANY_ENTRIES", 2);
                long entryBytes = 0;
                int n;
                while ((n = zis.read(buf)) != -1) {
                    entryBytes += n;
                    totalDecoded += n;
                    if (entryBytes > maxEntryBytes) reject("ENTRY_TOO_LARGE", 2);
                    if (totalDecoded > maxDecodedBytes) reject("DECODED_BYTES_EXCEEDED", 2);
                }
                if (entryBytes > maxObservedEntry) maxObservedEntry = entryBytes;
                zis.closeEntry();
            }
        } catch (ZipException e) {
            String msg = e.getMessage() == null ? "" : e.getMessage().toLowerCase(Locale.ROOT);
            if (msg.contains("encrypted")) reject("ENCRYPTED_ARCHIVE", 2);
            reject("INVALID_ZIP", 2);
        } catch (EOFException e) {
            reject("INVALID_ZIP", 2);
        }

        if (entries == 0) reject("INVALID_ZIP", 2);
        System.out.printf(
            Locale.ROOT,
            "ZIP_OK sha256=%s file_bytes=%d entries=%d decoded_bytes=%d max_entry_bytes=%d%n",
            actualSha256, rawBytes, entries, totalDecoded, maxObservedEntry
        );
    }
}
