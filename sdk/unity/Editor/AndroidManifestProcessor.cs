using System;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using UnityEditor;
using UnityEditor.Android;
using UnityEditor.Build;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class AndroidManifestProcessor : IPostGenerateGradleAndroidProject
    {
        public int callbackOrder => 1000;
        private static readonly XNamespace Android = "http://schemas.android.com/apk/res/android";

        public void OnPostGenerateGradleAndroidProject(string path)
        {
            var config = Resources.Load<AzcadeConfig>("AzcadeConfig");
            if (config == null) throw new BuildFailedException("Create Resources/AzcadeConfig.asset.");
            config.Validate();
            // Check all generated manifests, including launcher and plugin libraries.
            var root = Directory.GetParent(path)?.FullName ?? path;
            foreach (var file in Directory.GetFiles(root, "AndroidManifest.xml", SearchOption.AllDirectories))
                RejectBroadVisibility(XDocument.Load(file));
            var manifestPath = Path.Combine(path, "src/main/AndroidManifest.xml");
            var document = XDocument.Load(manifestPath);
            Inject(document, config.GameSlug);
            document.Save(manifestPath);
        }

        public static void RejectBroadVisibility(XDocument document)
        {
            if (document.Descendants().Any(e =>
                ((string)e.Attribute(Android + "name")) == "android.permission.QUERY_ALL_PACKAGES"))
                throw new BuildFailedException("QUERY_ALL_PACKAGES is forbidden.");
        }

        public static void Inject(XDocument document, string slug)
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(slug ?? "", @"^[a-z0-9]+(?:-[a-z0-9]+)*\z"))
                throw new BuildFailedException("Invalid AZCADE game slug.");
            RejectBroadVisibility(document);
            var application = document.Root?.Element("application");
            // Identify the launcher rather than selecting an arbitrary plugin activity.
            var activities = application?.Elements("activity").Where(a =>
                a.Elements("intent-filter").Any(f =>
                    f.Elements("action").Any(x => (string)x.Attribute(Android + "name") == "android.intent.action.MAIN") &&
                    f.Elements("category").Any(x => (string)x.Attribute(Android + "name") == "android.intent.category.LAUNCHER"))).ToArray();
            if (activities == null || activities.Length != 1)
                throw new BuildFailedException("Expected one Unity launcher activity in unityLibrary manifest.");
            var activity = activities[0];
            // Only replace filters owned by this SDK. Preserve launcher and other integrations.
            foreach (var filter in activity.Elements("intent-filter").Where(f =>
                f.Elements("action").Any(x => (string)x.Attribute(Android + "name") == "com.azcade.GAME") ||
                f.Elements("data").Any(x => (string)x.Attribute(Android + "scheme") == "azcade-game")).ToArray())
                filter.Remove();
            activity.SetAttributeValue(Android + "exported", "true");
            activity.Add(new XElement("intent-filter",
                Named("action", "com.azcade.GAME"), Named("category", "android.intent.category.DEFAULT")));
            activity.Add(new XElement("intent-filter",
                Named("action", "android.intent.action.VIEW"),
                Named("category", "android.intent.category.DEFAULT"),
                Named("category", "android.intent.category.BROWSABLE"),
                new XElement("data", new XAttribute(Android + "scheme", "azcade-game"),
                    new XAttribute(Android + "host", slug))));
        }

        private static XElement Named(string element, string name) =>
            new XElement(element, new XAttribute(Android + "name", name));
    }
}
