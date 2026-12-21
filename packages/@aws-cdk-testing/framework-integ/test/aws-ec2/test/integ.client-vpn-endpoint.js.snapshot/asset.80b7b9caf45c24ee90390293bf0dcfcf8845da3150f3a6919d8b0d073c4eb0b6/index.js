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
exports.handler = handler;
const fs = __importStar(require("fs"));
const client_acm_1 = require("@aws-sdk/client-acm");
const acm = new client_acm_1.ACM();
async function handler(event) {
    switch (event.RequestType) {
        case 'Create':
            let serverImport;
            if (!event.ResourceProperties.ServerCertificateArn) {
                serverImport = await acm.importCertificate({
                    Certificate: fs.readFileSync('./server.crt'),
                    PrivateKey: fs.readFileSync('./server.key'),
                    CertificateChain: fs.readFileSync('./ca.crt'),
                });
            }
            let clientImport;
            if (!event.ResourceProperties.ClientCertificateArn) {
                clientImport = await acm.importCertificate({
                    Certificate: fs.readFileSync('./client1.domain.tld.crt'),
                    PrivateKey: fs.readFileSync('./client1.domain.tld.key'),
                    CertificateChain: fs.readFileSync('./ca.crt'),
                });
            }
            return {
                Data: {
                    ServerCertificateArn: serverImport?.CertificateArn,
                    ClientCertificateArn: clientImport?.CertificateArn,
                },
            };
        case 'Update':
            return;
        case 'Delete':
            if (event.ResourceProperties.ServerCertificateArn) {
                await acm.deleteCertificate({
                    CertificateArn: event.ResourceProperties.ServerCertificateArn,
                });
            }
            if (event.ResourceProperties.ClientCertificateArn) {
                await acm.deleteCertificate({
                    CertificateArn: event.ResourceProperties.ClientCertificateArn,
                });
            }
            return;
    }
}
