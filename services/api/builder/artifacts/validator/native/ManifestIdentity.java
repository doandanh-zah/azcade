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

/** Exact values from binary AndroidManifest.xml, never human-readable tool output. */
class ManifestIdentity {
    private static final String ANDROID = "http://schemas.android.com/apk/res/android";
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
                    if (ANDROID.equals(namespace) && "versionCodeMajor".equals(name))
                        throw new InvalidManifest();
                    boolean packageName = namespace.isEmpty() && "package".equals(name);
                    boolean version = ANDROID.equals(namespace) &&
                        ("versionName".equals(name) || "versionCode".equals(name));
                    if (!packageName && !version) continue;
                    int id = parser.getAttributeNameResourceId(i);
                    if (packageName ? id != 0 : id != ("versionName".equals(name) ? 0x0101021c : 0x0101021b))
                        throw new InvalidManifest();
                    String value;
                    if ("versionCode".equals(name)) {
                        if (parser.getAttributeValueType(i) != AndroidBinXmlParser.VALUE_TYPE_INT)
                            throw new InvalidManifest();
                        int code = parser.getAttributeIntValue(i);
                        if (code <= 0) throw new InvalidManifest();
                        value = Integer.toString(code);
                    } else {
                        if (parser.getAttributeValueType(i) != AndroidBinXmlParser.VALUE_TYPE_STRING)
                            throw new InvalidManifest();
                        value = parser.getAttributeStringValue(i);
                    }
                    if (values.put(name, value) != null) throw new InvalidManifest();
                }
            }
            if (!root || values.size() != 3 || values.get("versionName").isEmpty())
                throw new InvalidManifest();
            String packageName = encoded(values.get("package"));
            String versionName = encoded(values.get("versionName"));
            System.out.println("IDENTITY");
            System.out.println(packageName);
            System.out.println(values.get("versionCode"));
            System.out.println(versionName);
        } catch (ApkFormatException | AndroidBinXmlParser.XmlParserException | InvalidManifest e) {
            System.out.println("INVALID_MANIFEST");
            System.exit(2);
        }
        // VM/resource/I/O/linkage/compiler failures deliberately remain uncertain, not bad APK.
    }
    private static class InvalidManifest extends Exception {}
}
