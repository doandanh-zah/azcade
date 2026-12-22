using System;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace AzcadeSdk
{
    public sealed class AzcadeLoginTimeoutException : TimeoutException { }
    // Internal candidate channel only. Intentionally NOT connected to LoginAsync.
    // The future caller must exchange, compare state/version, authenticate registration
    // and verify its current own package/certificate before installing a session.
    internal static class AndroidLoginBridge
    {
        internal static async Task<JObject> RequestCandidateAsync(AzcadeConfig config, string lobbyPackage,
            string lobbyActivity, string certificate, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
#if UNITY_ANDROID && !UNITY_EDITOR
            config.Validate();
            using (var clock = new AndroidJavaClass("android.os.SystemClock"))
            using (var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer"))
            using (var activity = player.GetStatic<AndroidJavaObject>("currentActivity"))
            using (var bridge = new AndroidJavaClass("com.azcade.sdk.LoginBridgeActivity"))
            {
                long startedAt = clock.CallStatic<long>("elapsedRealtime");
                string id = bridge.CallStatic<string>("begin", activity, config.GameID, config.GameSlug, lobbyPackage, lobbyActivity, certificate);
                try
                {
                    while (clock.CallStatic<long>("elapsedRealtime") - startedAt < 120000L)
                    {
                        cancellationToken.ThrowIfCancellationRequested();
                        var candidate = bridge.CallStatic<string>("takeResult", id);
                        if (candidate != null)
                        {
                            cancellationToken.ThrowIfCancellationRequested();
                            return JObject.Parse(candidate);
                        }
                        await Task.Delay(25, cancellationToken);
                    }
                    throw new AzcadeLoginTimeoutException();
                }
                finally { bridge.CallStatic("cancel", id); }
            }
#else
            await Task.CompletedTask;
            throw new AzcadeNotSupportedException("LOGIN_HANDOFF_UNAVAILABLE");
#endif
        }
    }
}
