using System.IO;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.PackageManager;
using UnityEditor.UnityLinker;

namespace AzcadeSdk
{
    // UPM link.xml files are not discovered automatically in Unity 2022.3.
    public sealed class LinkerProcessor : IUnityLinkerProcessor
    {
        public int callbackOrder => 0;

        public string GenerateAdditionalLinkXmlFile(BuildReport report, UnityLinkerBuildPipelineData data)
        {
            var package = PackageInfo.FindForAssembly(typeof(AzcadeConfig).Assembly);
            if (package == null) throw new BuildFailedException("Install AZCADE as a UPM package.");
            var path = Path.Combine(package.resolvedPath, "Runtime/link.xml");
            if (!File.Exists(path)) throw new BuildFailedException("AZCADE linker preservation file is missing.");
            return path;
        }
    }
}
