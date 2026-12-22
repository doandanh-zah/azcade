using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace AzcadeSdk
{
    public static class IntegrationTools
    {
        private const string Root = "Assets/AzcadeIntegration";
        [MenuItem("AZCADE/Create Manager Prefab and Sample")]
        public static void CreateSample()
        {
            if (SeekerPreflight.ConfigurationAssets().Length > 0)
                throw new System.InvalidOperationException("A Resources/AzcadeConfig already exists. Preserve it and integrate the manager manually.");
            if (AssetDatabase.IsValidFolder(Root))
                throw new System.InvalidOperationException("Integration folder already exists; preserve or rename it before generating another sample.");
            AssetDatabase.CreateFolder("Assets", "AzcadeIntegration");
            AssetDatabase.CreateFolder(Root, "Resources");
            var config = ScriptableObject.CreateInstance<AzcadeConfig>();
            AssetDatabase.CreateAsset(config, Root + "/Resources/AzcadeConfig.asset");
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Additive);
            var manager = new GameObject("AzcadeManager"); SceneManager.MoveGameObjectToScene(manager, scene);
            manager.AddComponent<AzcadeManager>();
            PrefabUtility.SaveAsPrefabAsset(manager, Root + "/AzcadeManager.prefab");
            EditorSceneManager.SaveScene(scene, Root + "/Sample.unity");
            EditorSceneManager.CloseScene(scene, true);
            AssetDatabase.SaveAssets();
            Selection.activeObject = config;
        }
        [MenuItem("AZCADE/Export Integration Kit")]
        public static void Export()
        {
            if (!AssetDatabase.IsValidFolder(Root)) throw new System.InvalidOperationException("Create the sample first.");
            // Export public integration assets, not configured credentials or the UPM source.
            var config = AssetDatabase.LoadAssetAtPath<AzcadeConfig>(Root + "/Resources/AzcadeConfig.asset");
            if (config == null || !string.IsNullOrEmpty(config.GameID) || !string.IsNullOrEmpty(config.GameSlug) ||
                config.ApiBaseUrl != "https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api")
                throw new System.InvalidOperationException("Export only the unconfigured sample kit.");
            var path = EditorUtility.SaveFilePanel("Export integration kit", Application.dataPath, "AzcadeIntegration", "unitypackage");
            if (string.IsNullOrEmpty(path)) return;
            if (!Path.GetFullPath(path).StartsWith(Path.GetFullPath(Application.dataPath) + Path.DirectorySeparatorChar))
                throw new System.InvalidOperationException("Keep the export inside this SSD project's Assets folder.");
            var exportedRoot = Path.GetFullPath(Root) + Path.DirectorySeparatorChar;
            if (Path.GetFullPath(path).StartsWith(exportedRoot))
                throw new System.InvalidOperationException("Save outside the integration source folder.");
            AssetDatabase.ExportPackage(new[] { Root + "/Resources/AzcadeConfig.asset", Root + "/AzcadeManager.prefab", Root + "/Sample.unity" }, path, ExportPackageOptions.Default);
            // The receiving project must install com.azcade.sdk separately via UPM.
        }
    }
}
