import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { generateAll } from '../lib/cfn2ts';
import { moduleMapPath } from '../lib/module-topology';

// Generating from the full spec takes a while
jest.setTimeout(120_000);

describe('grants for alpha packages', () => {
  test('are generated when the package directory matches the CloudFormation namespace', async () => {
    await withAlphaPackage('aws-elasticache-alpha', {
      resources: {
        ServerlessCache: {
          grants: {
            connect: { actions: ['elasticache:Connect'] },
          },
        },
      },
    }, async (packageDir) => {
      await generateAll(packageDir, {
        scopeMapPath: moduleMapPath,
        isStable: false,
        singleModule: 'aws-elasticache',
      });

      expect(fs.existsSync(path.join(packageDir, 'lib', 'elasticache-grants.generated.ts'))).toBe(true);
    });
  });

  test('are generated when the package directory adds hyphens to the CloudFormation namespace', async () => {
    // AWS::BedrockAgentCore is published as @aws-cdk/aws-bedrock-agentcore-alpha,
    // while the module name derived from the namespace is aws-bedrockagentcore.
    await withAlphaPackage('aws-bedrock-agentcore-alpha', {
      resources: {
        Runtime: {
          grants: {
            invokeRuntime: { actions: ['bedrock-agentcore:InvokeAgentRuntime'] },
          },
        },
      },
    }, async (packageDir) => {
      await generateAll(packageDir, {
        scopeMapPath: moduleMapPath,
        isStable: false,
        singleModule: 'aws-bedrock-agentcore',
      });

      const grantsFile = path.join(packageDir, 'lib', 'bedrockagentcore-grants.generated.ts');
      expect(fs.existsSync(grantsFile)).toBe(true);
      const contents = fs.readFileSync(grantsFile, 'utf-8');
      expect(contents).toContain('export class RuntimeGrants');
      expect(contents).toContain('bedrock-agentcore:InvokeAgentRuntime');
    });
  });
});

/**
 * Create a temporary alpha package directory containing the given grants.json,
 * the way `gen-cdk` sees it when run from `packages/@aws-cdk/<name>`.
 */
async function withAlphaPackage(name: string, grants: unknown, block: (packageDir: string) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spec2cdk-alpha-'));
  const packageDir = path.join(root, name);
  fs.mkdirSync(packageDir, { recursive: true });
  fs.writeFileSync(path.join(packageDir, 'grants.json'), JSON.stringify(grants, undefined, 2));

  try {
    await block(packageDir);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
