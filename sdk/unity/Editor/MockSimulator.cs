using System;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEditor;
using UnityEngine;

namespace AzcadeSdk
{
    public enum SimulatedRound { SGT, NonSGT, CapReached, Rejected }
    public sealed class EditorMockTransport : ISdkTransport
    {
        private readonly string gameId;
        public SimulatedRound Scenario;
        public EditorMockTransport(string gameId) { this.gameId = gameId; }
        public Task<SdkResponse> PostAsync(string path, string json, string token, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var request = JObject.Parse(json); JObject reply; int status = 200;
            var verified = Scenario != SimulatedRound.NonSGT;
            if (path == "/v1/handoff/exchange")
                reply = new JObject { ["purpose"] = "auth", ["wallet"] = "SIMULATION_ONLY", ["sgtMint"] = verified ? "SIMULATION_ONLY" : null, ["seekerVerified"] = verified, ["sdkToken"] = "SIMULATION_ONLY" };
            else if (path == "/v1/sdk/rounds/start")
            {
                status = 201;
                reply = new JObject { ["sessionId"] = Guid.NewGuid().ToString(), ["gameId"] = gameId,
                    ["startedAt"] = DateTimeOffset.UtcNow.ToString("O"), ["expiresAt"] = DateTimeOffset.UtcNow.AddHours(1).ToString("O"), ["nonce"] = new string('0', 32) };
            }
            else if (path == "/v1/sdk/rounds/submit")
            {
                var azc = new JObject { ["balance"] = verified ? 5 : 0, ["earnedToday"] = verified ? 5 : 0, ["dailyCap"] = 5 };
                reply = new JObject { ["sessionId"] = request["sessionId"] };
                if (Scenario == SimulatedRound.Rejected || Scenario == SimulatedRound.CapReached)
                {
                    status = Scenario == SimulatedRound.Rejected ? 422 : 429;
                    reply["error"] = new JObject { ["code"] = status == 422 ? "SESSION_REJECTED" : "AZC_CAP_REACHED" };
                    if (status == 429) reply["azc"] = azc;
                }
                else
                {
                    reply["status"] = "confirmed";
                    reply["grant"] = new JObject { ["requested"] = verified ? 5 : 0, ["awarded"] = verified ? 5 : 0,
                        ["capReached"] = verified, ["seekerVerified"] = verified, ["azc"] = azc };
                }
            }
            else throw new InvalidOperationException("Route is not part of the simulation.");
            return Task.FromResult(new SdkResponse(status, reply.ToString(Newtonsoft.Json.Formatting.None)));
        }
    }
    public sealed class MockSimulator : EditorWindow
    {
        private SimulatedRound scenario;
        private string result = "Simulation only. No network, wallet, rewards or receipts.";
        private bool running;
        [MenuItem("AZCADE/Mock Simulator")]
        public static void Open() => GetWindow<MockSimulator>("SDK Simulator");
        private void OnGUI()
        {
            EditorGUILayout.HelpBox(result, MessageType.Info);
            scenario = (SimulatedRound)EditorGUILayout.EnumPopup("Synthetic outcome", scenario);
            GUI.enabled = !running;
            if (GUILayout.Button("Simulate explicit handoff + round")) Run();
            EditorGUILayout.LabelField("LoginAsync: unavailable. SKU purchase/ownership: unsupported.");
            GUI.enabled = true;
        }
        private async void Run()
        {
            running = true;
            var config = CreateInstance<AzcadeConfig>();
            try
            {
                config.GameID = "00000000-0000-4000-8000-000000000001"; config.GameSlug = "simulation-only";
                var client = new Azcade(config, new EditorMockTransport(config.GameID) { Scenario = scenario });
                await client.AcceptHandoffAsync(new string('0', 64));
                var round = await client.StartRoundAsync();
                var receipt = await client.SubmitRoundAsync(round.RoundId, new RoundSubmission(RoundOutcome.Complete, 0, null));
                result = "SIMULATION: " + receipt.Status + ". No real award or device acceptance.";
            }
            catch (Exception) { result = "Simulation failed. No real operation occurred."; }
            finally { DestroyImmediate(config); running = false; Repaint(); }
        }
    }
}
