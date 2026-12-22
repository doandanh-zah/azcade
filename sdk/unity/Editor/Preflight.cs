using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class SeekerPreflight : EditorWindow, IPreprocessBuildWithReport
    {
        public int callbackOrder => 0;
        [MenuItem("AZCADE/Seeker Preflight")]
        public static void Open() => GetWindow<SeekerPreflight>("Seeker Preflight");
        private void OnGUI()
        {
            EditorGUILayout.HelpBox("Native Login and SKU commerce remain unavailable. Checks do not establish device acceptance.", MessageType.Info);
            foreach (var issue in Check()) EditorGUILayout.HelpBox(issue, MessageType.Error);
            if (GUILayout.Button("Refresh")) Repaint();
        }
        public void OnPreprocessBuild(BuildReport report)
        {
            var issues = Check();
            if (issues.Count > 0) throw new BuildFailedException(string.Join("\n", issues));
        }
        public static string[] ConfigurationAssets() => AssetDatabase.FindAssets("t:AzcadeConfig")
            .Select(AssetDatabase.GUIDToAssetPath).Where(p => p.Replace('\\', '/').EndsWith("/Resources/AzcadeConfig.asset", StringComparison.Ordinal)).ToArray();
        public static List<string> Check()
        {
            var issues = new List<string>();
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.Android) issues.Add("Select Android build target.");
            if (PlayerSettings.GetScriptingBackend(BuildTargetGroup.Android) != ScriptingImplementation.IL2CPP) issues.Add("Select IL2CPP scripting backend.");
            if (PlayerSettings.Android.minifyDebug || PlayerSettings.Android.minifyRelease)
                issues.Add("Disable Android minification until JNI shrinker keep rules are integrated and validated.");
            if ((int)PlayerSettings.Android.minSdkVersion < 26) issues.Add("Native candidate bridge requires Android API 26 or later.");
            if ((PlayerSettings.Android.targetArchitectures & AndroidArchitecture.ARM64) == 0) issues.Add("Enable ARM64.");
            if (ConfigurationAssets().Length > 1) issues.Add("Remove duplicate Resources/AzcadeConfig assets.");
            var config = Resources.Load<AzcadeConfig>("AzcadeConfig");
            if (config == null) issues.Add("Create Resources/AzcadeConfig.asset.");
            else
            {
                try { config.Validate(); if (!Guid.TryParse(config.GameID, out _)) issues.Add("GameID must be a registered UUID."); }
                catch (Exception) { issues.Add("Game identity or API base URL is invalid."); }
            }
            try { new LinkerProcessor().GenerateAdditionalLinkXmlFile(null, null); }
            catch (Exception) { issues.Add("Package linker preservation is missing."); }
            foreach (var path in Directory.GetFiles(Application.dataPath, "AndroidManifest.xml", SearchOption.AllDirectories))
            {
                try
                {
                    var doc = XDocument.Load(path); AndroidManifestProcessor.RejectBroadVisibility(doc);
                    if (config != null && Path.GetFullPath(path) == Path.GetFullPath("Assets/Plugins/Android/AndroidManifest.xml"))
                        AndroidManifestProcessor.Inject(doc, config.GameSlug); // dry run only
                }
                catch (Exception) { issues.Add("Android manifest cannot satisfy SDK rules: " + Path.GetFileName(path)); }
            }
            // Heuristic for bundled credential files, not a substitute for repository secret scanning.
            foreach (var path in Directory.GetFiles(Application.dataPath, "*", SearchOption.AllDirectories))
            {
                var name = Path.GetFileName(path).ToLowerInvariant();
                if (name == ".env" || name.EndsWith(".pem") || name.EndsWith(".key") || name.Contains("keypair"))
                    issues.Add("Remove credential-like bundled asset: " + Path.GetFileName(path));
            }
            return issues;
        }
    }
}
