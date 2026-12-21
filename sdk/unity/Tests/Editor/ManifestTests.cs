using System.Linq;
using System.Xml.Linq;
using NUnit.Framework;
using UnityEditor.Build;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class ManifestTests
    {
        private static XDocument Manifest() => XDocument.Parse(@"<manifest xmlns:android='http://schemas.android.com/apk/res/android'>
          <application><activity android:name='Plugin'/><activity android:name='Unity'>
          <intent-filter><action android:name='android.intent.action.MAIN'/>
          <category android:name='android.intent.category.LAUNCHER'/></intent-filter>
          </activity></application></manifest>");

        [Test]
        public void InjectionIsIdempotentAndPreservesLauncher()
        {
            var manifest = Manifest();
            AndroidManifestProcessor.Inject(manifest, "test-game");
            var once = manifest.ToString();
            AndroidManifestProcessor.Inject(manifest, "test-game");
            Assert.That(manifest.ToString(), Is.EqualTo(once));
            Assert.That(manifest.Descendants("intent-filter").Count(), Is.EqualTo(3));
            Assert.That(manifest.Descendants("activity").First().Elements().Count(), Is.Zero);
        }

        [Test]
        public void SlugChangesReplaceOldHost()
        {
            var manifest = Manifest();
            AndroidManifestProcessor.Inject(manifest, "old-game");
            AndroidManifestProcessor.Inject(manifest, "new-game");
            Assert.That(manifest.ToString(), Does.Not.Contain("old-game"));
            Assert.That(manifest.ToString(), Does.Contain("new-game"));
        }

        [Test]
        public void RejectsBroadPermission()
        {
            var manifest = Manifest();
            manifest.Root.Add(XElement.Parse(@"<uses-permission xmlns:android='http://schemas.android.com/apk/res/android' android:name='android.permission.QUERY_ALL_PACKAGES'/>"));
            Assert.Throws<BuildFailedException>(() => AndroidManifestProcessor.Inject(manifest, "test-game"));
        }

        [TestCase("")]
        [TestCase("BAD")]
        [TestCase("game\n")]
        [TestCase("../game")]
        public void RejectsInvalidSlug(string slug) =>
            Assert.Throws<BuildFailedException>(() => AndroidManifestProcessor.Inject(Manifest(), slug));

        [Test]
        public void MissingLauncherFailsClosed() => Assert.Throws<BuildFailedException>(() =>
            AndroidManifestProcessor.Inject(XDocument.Parse("<manifest><application/></manifest>"), "test-game"));

        [Test]
        public void LinkerCallbackRegistersPackagePreservationFile()
        {
            var path = new LinkerProcessor().GenerateAdditionalLinkXmlFile(null, null);
            var document = XDocument.Load(path);
            Assert.That(document.Root.Name.LocalName, Is.EqualTo("linker"));
            Assert.That(document.Descendants("assembly").Any(a =>
                (string)a.Attribute("fullname") == "Azcade.Runtime" &&
                (string)a.Attribute("preserve") == "all"), Is.True);
            Assert.That(document.Descendants("assembly").Any(a =>
                (string)a.Attribute("fullname") == "Newtonsoft.Json" &&
                (string)a.Attribute("preserve") == "all"), Is.True);
        }

        [Test]
        public void ConfigRequiresGameIdentity()
        {
            var config = ScriptableObject.CreateInstance<AzcadeConfig>();
            try { Assert.Throws<System.InvalidOperationException>(() => config.Validate()); }
            finally { Object.DestroyImmediate(config); }
        }
    }
}
