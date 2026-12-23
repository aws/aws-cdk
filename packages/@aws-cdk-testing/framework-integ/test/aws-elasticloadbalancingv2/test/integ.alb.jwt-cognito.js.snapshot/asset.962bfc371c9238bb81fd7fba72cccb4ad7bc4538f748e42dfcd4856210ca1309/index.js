"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.handler = void 0;
/* eslint-disable @typescript-eslint/no-require-imports */
const client_cognito_identity_provider_1 = require("@aws-sdk/client-cognito-identity-provider");
const https = __importStar(require("https"));
const handler = async (event) => {
    const mode = event?.token ?? 'valid';
    const headers = {};
    if (mode !== 'missing') {
        const cognitoClient = new client_cognito_identity_provider_1.CognitoIdentityProviderClient({});
        // Authenticate with Cognito to get JWT
        const authResponse = await cognitoClient.send(new client_cognito_identity_provider_1.AdminInitiateAuthCommand({
            UserPoolId: process.env.USER_POOL_ID,
            ClientId: process.env.CLIENT_ID,
            AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
            AuthParameters: {
                USERNAME: process.env.TEST_USERNAME,
                PASSWORD: process.env.TEST_PASSWORD,
            },
        }));
        const result = authResponse.AuthenticationResult;
        let token = mode === 'wrong-claim' ? result.IdToken : result.AccessToken;
        if (mode === 'invalid') {
            // Break the signature by replacing its last characters
            token = `${token.slice(0, -8)}AAAAAAAA`;
        }
        headers.Authorization = `Bearer ${token}`;
    }
    // Make HTTPS request to ALB
    const { statusCode, body } = await new Promise((resolve, reject) => {
        const req = https.get(process.env.TEST_URL, { headers }, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => resolve({ statusCode: res.statusCode ?? 0, body: data }));
        });
        req.on('error', reject);
    });
    if (mode === 'valid') {
        return statusCode === 200 ? body : `Unexpected status ${statusCode}`;
    }
    // The ALB must reject the request instead of passing it to the next action
    return statusCode >= 400 && statusCode < 500 && body !== 'Authenticated' ? 'Rejected' : `Unexpected status ${statusCode}`;
};
exports.handler = handler;
