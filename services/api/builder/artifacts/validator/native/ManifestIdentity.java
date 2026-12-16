import com.android.apksig.apk.ApkUtils;
import com.android.apksig.apk.ApkFormatException;
import com.android.apksig.internal.apk.AndroidBinXmlParser;
import com.android.apksig.util.DataSources;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.CharBuffer;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;

/** Exact values from binary AndroidManifest.xml, never human-readable tool output. */
class ManifestIdentity {
    private static final String ANDROID = "http://schemas.android.com/apk/res/android";
    private static final Map<Integer, String> IDENTITY_IDS = Map.of(
        0x0101021b, "versionCode", 0x0101021c, "versionName", 0x01010576, "versionCodeMajor");
    private static String encoded(String value) throws InvalidManifest {
        try {
            ByteBuffer utf8 = StandardCharsets.UTF_8.newEncoder().encode(CharBuffer.wrap(value));
            byte[] bytes = new byte[utf8.remaining()];
            utf8.get(bytes);
            return Base64.getEncoder().encodeToString(bytes);
        } catch (CharacterCodingException e) {
            throw new InvalidManifest();
        }
    }
    public static void main(String[] args) throws Exception {
        try (RandomAccessFile apk = new RandomAccessFile(args[0], "r")) {
            AndroidBinXmlParser parser = new AndroidBinXmlParser(
                ApkUtils.getAndroidManifest(DataSources.asDataSource(apk)));
            Map<String, String> values = new HashMap<>();
            Set<Integer> seenIds = new HashSet<>();
            boolean root = false;
            while (parser.next() != AndroidBinXmlParser.EVENT_END_DOCUMENT) {
                if (parser.getEventType() != AndroidBinXmlParser.EVENT_START_ELEMENT) continue;
                if (parser.getDepth() != 1) continue;
                if (root || !"manifest".equals(parser.getName()) ||
                        !parser.getNamespace().isEmpty()) throw new InvalidManifest();
                root = true;
                for (int i = 0; i < parser.getAttributeCount(); i++) {
                    String name = parser.getAttributeName(i);
                    String namespace = parser.getAttributeNamespace(i);
                    // Inspect resource identity before ignoring an unknown spelling.
                    int id = parser.getAttributeNameResourceId(i);
                    String expectedName = IDENTITY_IDS.get(id);
                    if (expectedName != null && (!expectedName.equals(name) ||
                            !ANDROID.equals(namespace) || !seenIds.add(id)))
                        throw new InvalidManifest();
                    boolean namedVersion = IDENTITY_IDS.containsValue(name);
                    if (namedVersion && (expectedName == null || !ANDROID.equals(namespace)))
                        throw new InvalidManifest();
                    boolean packageName = "package".equals(name);
                    if (packageName && (!namespace.isEmpty() || id != 0))
                        throw new InvalidManifest();
                    if (!packageName && !namedVersion) continue;
                    String value;
                    if ("versionCode".equals(name) || "versionCodeMajor".equals(name)) {
                        if (parser.getAttributeValueType(i) != AndroidBinXmlParser.VALUE_TYPE_INT)
                            throw new InvalidManifest();
                        int code = parser.getAttributeIntValue(i);
                        value = Long.toString(Integer.toUnsignedLong(code));
                    } else {
                        if (parser.getAttributeValueType(i) != AndroidBinXmlParser.VALUE_TYPE_STRING)
                            throw new InvalidManifest();
                        value = parser.getAttributeStringValue(i);
                    }
                    if (values.put(name, value) != null) throw new InvalidManifest();
                }
            }
            if (!root || !values.keySet().containsAll(Set.of("package", "versionCode", "versionName")) || values.get("versionName").isEmpty())
                throw new InvalidManifest();
            long major = Long.parseLong(values.getOrDefault("versionCodeMajor", "0"));
            long low = Long.parseLong(values.get("versionCode"));
            // Bound before shift, so overflow cannot conceal an unsafe long version.
            if (major > 0x1fffffL) throw new InvalidManifest();
            long versionCode = (major << 32) | low;
            if (versionCode <= 0 || versionCode > 9007199254740991L) throw new InvalidManifest();
            String packageName = encoded(values.get("package"));
            String versionName = encoded(values.get("versionName"));
            System.out.println("IDENTITY");
            System.out.println(packageName);
            System.out.println(versionCode);
            System.out.println(versionName);
        } catch (ApkFormatException | AndroidBinXmlParser.XmlParserException | InvalidManifest e) {
            System.out.println("INVALID_MANIFEST");
            System.exit(2);
        }
        // VM/resource/I/O/linkage/compiler failures deliberately remain uncertain, not bad APK.
    }
    private static class InvalidManifest extends Exception {}
}
