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

// packages/@aws-cdk-testing/framework-integ/test/aws-bedrockagentcore/test/agentcore/identity/identity-grants-probe/index.ts
var index_exports = {};
__export(index_exports, {
  handler: () => handler
});
module.exports = __toCommonJS(index_exports);
var import_client_bedrock_agentcore_control = require("@aws-sdk/client-bedrock-agentcore-control");
var import_client_bedrock_agentcore = require("@aws-sdk/client-bedrock-agentcore");
var import_client_secrets_manager = require("@aws-sdk/client-secrets-manager");
function nameFromArn(arn) {
  const resource = (arn ?? "").split(":")[5] ?? "";
  const segments = resource.split("/");
  const name = segments[segments.length - 1];
  if (!name) {
    throw new Error(`Unable to parse resource name from ARN: ${arn}`);
  }
  return name;
}
function isAccessDenied(error) {
  const message = error instanceof Error ? error.message : String(error);
  const name = typeof error === "object" && error !== null && "name" in error ? String(error.name) : "";
  const httpStatus = typeof error === "object" && error !== null && "$metadata" in error ? error.$metadata?.httpStatusCode : 0;
  return httpStatus === 403 || name.includes("AccessDenied") || name.includes("Unauthorized") || name.includes("Forbidden") || message.includes("AccessDenied") || message.includes("not authorized") || message.includes("Not authorized");
}
function describeError(error) {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
async function handler() {
  try {
    const controlClient = new import_client_bedrock_agentcore_control.BedrockAgentCoreControlClient({});
    const runtimeClient = new import_client_bedrock_agentcore.BedrockAgentCoreClient({});
    const apiKeyName = nameFromArn(process.env.API_KEY_PROVIDER_ARN);
    const oauthName = nameFromArn(process.env.OAUTH_PROVIDER_ARN);
    const workloadName = nameFromArn(process.env.WORKLOAD_IDENTITY_ARN);
    const expectedDenied = JSON.parse(process.env.EXPECTED_DENIED || "[]");
    const results = [];
    const accessDenied = [];
    async function probe(category, type, call) {
      try {
        await call();
        results.push({ category, type, status: "succeeded" });
      } catch (error) {
        if (isAccessDenied(error)) {
          accessDenied.push({ category, type });
        } else {
          results.push({ category, type, status: "authorized_non_access_error", error: describeError(error) });
        }
      }
    }
    let workloadIdentityToken = "";
    await probe("use", "use_get_workload_access_token", async () => {
      const tokenResp = await runtimeClient.send(new import_client_bedrock_agentcore.GetWorkloadAccessTokenCommand({ workloadName }));
      workloadIdentityToken = tokenResp.workloadAccessToken ?? "";
    });
    if (workloadIdentityToken) {
      await probe("use", "use_get_resource_api_key", () => runtimeClient.send(new import_client_bedrock_agentcore.GetResourceApiKeyCommand({
        resourceCredentialProviderName: apiKeyName,
        workloadIdentityToken
      })));
    }
    let oauthSecretArn;
    try {
      const oauthDef = await controlClient.send(new import_client_bedrock_agentcore_control.GetOauth2CredentialProviderCommand({ name: oauthName }));
      oauthSecretArn = oauthDef.clientSecretArn?.secretArn;
    } catch (error) {
      throw new Error(`Could not look up the OAuth2 provider's secret ARN: ${describeError(error)}`);
    }
    if (!oauthSecretArn) {
      throw new Error("GetOauth2CredentialProvider returned no clientSecretArn.secretArn");
    }
    const smClient = new import_client_secrets_manager.SecretsManagerClient({});
    await probe("use", "use_get_oauth2_secret", () => smClient.send(new import_client_secrets_manager.GetSecretValueCommand({ SecretId: oauthSecretArn })));
    await probe("read", "read_api_key", () => controlClient.send(new import_client_bedrock_agentcore_control.GetApiKeyCredentialProviderCommand({ name: apiKeyName })));
    await probe("read", "read_oauth", () => controlClient.send(new import_client_bedrock_agentcore_control.GetOauth2CredentialProviderCommand({ name: oauthName })));
    await probe("read", "read_workload_identity", () => controlClient.send(new import_client_bedrock_agentcore_control.GetWorkloadIdentityCommand({ name: workloadName })));
    await probe("admin", "admin_api_key", () => controlClient.send(new import_client_bedrock_agentcore_control.UpdateApiKeyCredentialProviderCommand({
      name: apiKeyName,
      apiKey: "integ-placeholder-api-key"
    })));
    await probe("admin", "admin_oauth", () => controlClient.send(new import_client_bedrock_agentcore_control.UpdateOauth2CredentialProviderCommand({
      name: oauthName,
      credentialProviderVendor: "GithubOauth2",
      oauth2ProviderConfigInput: {
        githubOauth2ProviderConfig: { clientId: "integ-github-client-id", clientSecret: "integ-github-client-secret" }
      }
    })));
    await probe("admin", "admin_workload_identity", () => controlClient.send(new import_client_bedrock_agentcore_control.UpdateWorkloadIdentityCommand({ name: workloadName })));
    const unexpectedDenied = accessDenied.filter((d) => !expectedDenied.includes(d.category));
    const overPermissive = results.filter((r) => expectedDenied.includes(r.category));
    const attemptedCategories = [...results, ...accessDenied].map((r) => r.category);
    const missingDenied = expectedDenied.filter((category) => !attemptedCategories.includes(category));
    const passed = unexpectedDenied.length === 0 && overPermissive.length === 0 && missingDenied.length === 0;
    if (!passed) {
      console.error("GRANT TEST FAILED:", JSON.stringify({ unexpectedDenied, overPermissive, missingDenied }));
    }
    return { results, accessDenied, unexpectedDenied, overPermissive, missingDenied, passed };
  } catch (fatal) {
    const fatalType = fatal instanceof Error ? fatal.name : typeof fatal;
    console.error(`FATAL: probe execution failed (type=${fatalType})`);
    return {
      results: [],
      accessDenied: [],
      unexpectedDenied: [],
      overPermissive: [],
      missingDenied: [],
      passed: false,
      fatalError: fatal instanceof Error ? fatal.message : String(fatal)
    };
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handler
});
