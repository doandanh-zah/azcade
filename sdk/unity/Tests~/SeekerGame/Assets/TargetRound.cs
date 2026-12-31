using System;
using System.Threading.Tasks;
using AzcadeSdk;
using Newtonsoft.Json.Linq;
using UnityEngine;

// Developer verification game. No simulated auth, balance or rewards.
public sealed class TargetRound : MonoBehaviour
{
    private Azcade sdk;
    private RoundSession round;
    private string code = "", status = "Configure the real catalog game before accepting a Lobby handoff.";
    private int hits;
    private bool busy;
    private Rect target = new Rect(100, 350, 160, 100);
    private void Awake()
    {
        var config = Resources.Load<AzcadeConfig>("AzcadeConfig");
        sdk = new Azcade(config);
        sdk.Lifecycle.SetFocus(Application.isFocused);
    }
    private void OnApplicationPause(bool value) => sdk?.Lifecycle.SetPaused(value);
    private void OnApplicationFocus(bool value) => sdk?.Lifecycle.SetFocus(value);
    private void OnGUI()
    {
        var scale = Screen.width / 720f; GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1));
        GUILayout.BeginArea(new Rect(24, 24, 672, 300));
        GUILayout.Label("AZCADE SDK verification: tap 10 targets, then submit actual score.");
        GUILayout.Label("Native Login unavailable. SKU purchase and ownership unsupported.");
        GUILayout.Label(status); GUI.enabled = !busy;
        code = GUILayout.PasswordField(code, '*', 64, GUILayout.Height(42));
        if (GUILayout.Button("Accept explicit Lobby code", GUILayout.Height(45))) Run("exchange", async () =>
        { await sdk.AcceptHandoffAsync(code); code = ""; status = "Handoff accepted by API."; });
        if (GUILayout.Button("Start server round", GUILayout.Height(45))) Run("start", async () =>
        { if (round != null) throw new InvalidOperationException("Finish the current round first."); round = await sdk.StartRoundAsync(); hits = 0; status = "Round started. Tap the target."; });
        if (GUILayout.Button("Submit round", GUILayout.Height(45))) Run("submit", async () =>
        {
            if (round == null || hits < 10) throw new InvalidOperationException("Hit at least 10 targets first.");
            var result = await sdk.SubmitRoundAsync(round.RoundId, new RoundSubmission(RoundOutcome.Complete, hits, new JObject { ["targetHits"] = hits }));
            status = "Server: " + result.Status + (result.Grant == null ? "" : ", awarded " + result.Grant.Awarded);
            round = null;
        });
        GUI.enabled = true; GUILayout.EndArea();
        if (round != null && !busy && hits < 10 && GUI.Button(target, "TAP " + hits + "/10"))
        { hits++; target.x = UnityEngine.Random.Range(24, 480); target.y = UnityEngine.Random.Range(370, 900); }
    }
    private async void Run(string operation, Func<Task> action)
    {
        busy = true;
        try { await action(); }
        catch (AzcadeApiException error) { status = "API " + error.HttpStatus + ": " + error.Code; }
        catch (AzcadeTransportException) { status = operation == "submit" ? "Submit outcome unknown. Retry identical submit in this process." : operation == "exchange" ? "Exchange outcome unknown. Obtain a fresh handoff code." : "Start outcome unknown. No automatic retry; old session may exist on server."; }
        catch (Exception) { status = "Operation unavailable or invalid state. No success was inferred."; }
        finally { busy = false; }
    }
}
