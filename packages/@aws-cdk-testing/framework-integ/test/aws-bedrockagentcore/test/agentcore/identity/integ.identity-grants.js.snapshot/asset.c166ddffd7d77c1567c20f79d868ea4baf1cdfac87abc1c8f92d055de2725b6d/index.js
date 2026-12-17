"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// packages/@aws-cdk-testing/framework-integ/test/aws-bedrockagentcore/test/agentcore/identity/identity-grants-probe/import-probe.ts
var import_probe_exports = {};
__export(import_probe_exports, {
  handler: () => handler
});
module.exports = __toCommonJS(import_probe_exports);
var import_client_bedrock_agentcore_control = require("@aws-sdk/client-bedrock-agentcore-control");
var import_client_secrets_manager = require("@aws-sdk/client-secrets-manager");
var controlClient = new import_client_bedrock_agentcore_control.BedrockAgentCoreControlClient({});
var secretsClient = new import_client_secrets_manager.SecretsManagerClient({});
async function secretArnOf(name) {
  const provider = await controlClient.send(new import_client_bedrock_agentcore_control.GetApiKeyCredentialProviderCommand({ name }));
  const secretArn = provider.apiKeySecretArn?.secretArn;
  if (!secretArn) {
    throw new Error(`GetApiKeyCredentialProvider returned no apiKeySecretArn.secretArn for ${name}`);
  }
  return secretArn;
}
async function readSecret(secretArn) {
  try {
    await secretsClient.send(new import_client_secrets_manager.GetSecretValueCommand({ SecretId: secretArn }));
    return "allowed";
  } catch (error) {
    if (error instanceof Error && error.name === "AccessDeniedException") {
      return "denied";
    }
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
}
async function handler() {
  try {
    const own = await readSecret(await secretArnOf(process.env.OWN_PROVIDER_NAME ?? ""));
    const other = await readSecret(await secretArnOf(process.env.OTHER_PROVIDER_NAME ?? ""));
    const passed = own === "allowed" && other === "denied";
    if (!passed) {
      console.error("IMPORT GRANT TEST FAILED:", JSON.stringify({ own, other }));
    }
    return { own, other, passed };
  } catch (fatal) {
    console.error("FATAL:", fatal);
    return { passed: false, fatalError: fatal instanceof Error ? fatal.message : String(fatal) };
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handler
});
