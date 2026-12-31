using System;
using System.IO;
using AzcadeSdk;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class VerificationBuild
{
    public static void Prepare()
    {
        Directory.CreateDirectory("Assets/Resources"); Directory.CreateDirectory("Build");
        var config = AssetDatabase.LoadAssetAtPath<AzcadeConfig>("Assets/Resources/AzcadeConfig.asset");
        if (config == null)
        {
            config = ScriptableObject.CreateInstance<AzcadeConfig>();
            // Local build identity only, NOT a real registered catalog game.
            config.GameID = Environment.GetEnvironmentVariable("AZCADE_TEST_GAME_ID") ?? "00000000-0000-4000-8000-000000000001";
            config.GameSlug = Environment.GetEnvironmentVariable("AZCADE_TEST_GAME_SLUG") ?? "sdk-target-verification";
            AssetDatabase.CreateAsset(config, "Assets/Resources/AzcadeConfig.asset");
        }
        var gameId = Environment.GetEnvironmentVariable("AZCADE_TEST_GAME_ID");
        var gameSlug = Environment.GetEnvironmentVariable("AZCADE_TEST_GAME_SLUG");
        if (!string.IsNullOrWhiteSpace(gameId)) config.GameID = gameId;
        if (!string.IsNullOrWhiteSpace(gameSlug)) config.GameSlug = gameSlug;
        config.Validate(); EditorUtility.SetDirty(config);
        var signingPath = Environment.GetEnvironmentVariable("AZCADE_VERIFY_KEYSTORE");
        if (string.IsNullOrWhiteSpace(signingPath)) throw new InvalidOperationException("Provide the private SSD verification keystore via environment.");
        PlayerSettings.Android.useCustomKeystore = true;
        PlayerSettings.Android.keystoreName = signingPath;
        PlayerSettings.Android.keystorePass = Environment.GetEnvironmentVariable("AZCADE_VERIFY_KEY_PASSWORD");
        PlayerSettings.Android.keyaliasName = "azcade-sdk-verification";
        PlayerSettings.Android.keyaliasPass = Environment.GetEnvironmentVariable("AZCADE_VERIFY_KEY_PASSWORD");
        PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "com.azcade.sdkverification");
        PlayerSettings.productName = "AZCADE SDK Target Verification";
        PlayerSettings.bundleVersion = "0.1.1"; PlayerSettings.Android.bundleVersionCode = 2;
        PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel26;
        PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
        PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
        PlayerSettings.Android.minifyDebug = false; PlayerSettings.Android.minifyRelease = false;
        PlayerSettings.defaultInterfaceOrientation = UIOrientation.Portrait;
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        new GameObject("VerificationGame").AddComponent<TargetRound>();
        EditorSceneManager.SaveScene(scene, "Assets/Verification.unity");
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene("Assets/Verification.unity", true) };
        AssetDatabase.SaveAssets();
    }
    public static void BuildApk()
    {
        Prepare();
        var result = BuildPipeline.BuildPlayer(new BuildPlayerOptions { scenes = new[] { "Assets/Verification.unity" },
            locationPathName = "Build/azcade-sdk-verification.apk", target = BuildTarget.Android, options = BuildOptions.Development });
        if (result.summary.result != BuildResult.Succeeded) throw new Exception("Verification APK build failed.");
    }
}
