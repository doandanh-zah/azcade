using System;
using System.Text.RegularExpressions;
using UnityEngine;

namespace AzcadeSdk
{
    [CreateAssetMenu(menuName = "AZCADE/Config", fileName = "AzcadeConfig")]
    public sealed class AzcadeConfig : ScriptableObject
    {
        public string GameID = "";
        public string GameSlug = "";
        public string ApiBaseUrl = "https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api";

        public void Validate()
        {
            if (string.IsNullOrWhiteSpace(GameID))
                throw new InvalidOperationException("Configure AZCADE GameID.");
            if (!Regex.IsMatch(GameSlug ?? "", @"^[a-z0-9]+(?:-[a-z0-9]+)*\z"))
                throw new InvalidOperationException("Configure a lowercase game slug.");
            if (!Uri.TryCreate(ApiBaseUrl, UriKind.Absolute, out var uri) ||
                uri.Scheme != "https" || !string.IsNullOrEmpty(uri.UserInfo) ||
                !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
                throw new InvalidOperationException("Configure an HTTPS API base URL without credentials or query.");
        }
    }
}
