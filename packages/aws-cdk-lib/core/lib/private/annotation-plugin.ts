import * as path from 'node:path';
import type { IConstruct } from 'constructs';
import type { IPolicyValidationPlugin, IPolicyValidationContext } from '../validation';
import { iterateDfsPreorder } from './construct-iteration';
import { templateStackOf, stageOf } from './core-construct-finders';
import * as cxschema from '../../../cloud-assembly-schema';
import { CfnResource } from '../cfn-resource';
import type { NamedValidationPluginReport } from '../validation/private/report';
import { namespaceFromPluginName } from '../validation/private/validation-id';
import type { PolicyValidationPluginReport, PolicyViolation, PolicyViolatingResource } from '../validation/report';

/**
 * Wraps the annotation collection logic as an IPolicyValidationPlugin
 * so it can be run through the same unified plugin loop.
 *
 * Because the released version of this logic had a version where this plugin
 * was called 'Construct Annotations', and the CLI looked for the report issued
 * by this plugin by name, we need to keep the name stable for backwards
 * compatibility.
 *
 * However, the display title and acknowledgement title of annotations issued
 * by this plugin is now `Annotation::<rule-name>`, *unless* the annotation ID already
 * has a prefix in which case the prefix is preserved.
 */
export class AnnotationPlugin implements IPolicyValidationPlugin {
  public static NAME = 'Construct Annotations';
  public readonly name = AnnotationPlugin.NAME;

  constructor(private readonly report: NamedValidationPluginReport) {}

  public validate(_context: IPolicyValidationContext): PolicyValidationPluginReport {
    return this.report;
  }
}

/**
 * Collect annotation metadata (warnings and errors) from the construct tree
 * and convert them into a NamedValidationPluginReport that can be merged
 * into the same report pipeline as plugin violations.
 */
export function collectAnnotationReport(root: IConstruct): IPolicyValidationPlugin | undefined {
  const myNamespace = namespaceFromPluginName(AnnotationPlugin.NAME);

  const violationMap = new Map<string, PolicyViolation & { violatingResources: PolicyViolatingResource[] }>();

  for (const construct of iterateDfsPreorder(root)) {
    for (const entry of construct.node.metadata) {
      if (entry.type !== cxschema.ArtifactMetadataEntryType.WARN && entry.type !== cxschema.ArtifactMetadataEntryType.ERROR) {
        continue;
      }

      const severity = entry.type === cxschema.ArtifactMetadataEntryType.ERROR ? 'error' : 'warning';
      let { message, ruleName } = splitDescriptionAndId(String(entry.data));

      if (ruleName && !ruleName.includes('::')) {
        ruleName = `${myNamespace}::${ruleName}`;
      }

      let templatePath: string | undefined;
      try {
        templatePath = path.join(stageOf(construct)?.outdir ?? '.', templateStackOf(construct).templateFile);
      } catch (e) {
        // Construct is not inside a Stack
      }

      const resourceLogicalId = CfnResource.isCfnResource(construct)
        ? templateStackOf(construct).resolve(construct.logicalId)
        : undefined;

      const violatingResource: PolicyViolatingResource = {
        constructPath: construct.node.path,
        resourceLogicalId,
        templatePath,
        locations: [],
      };

      const key = `${ruleName}|${severity}|${message}`;
      const existing = violationMap.get(key);
      if (existing) {
        existing.violatingResources.push(violatingResource);
      } else {
        violationMap.set(key, {
          ruleName: ruleName ?? `${myNamespace}::${severity}-annotation`,
          description: message,
          severity,
          violatingResources: [violatingResource],
          ruleMetadata: {
            'cdk:annotation': 'true',
          },
        });
      }
    }
  }

  const violations = Array.from(violationMap.values());
  if (violations.length === 0) {
    return undefined;
  }

  const hasErrors = violations.some(v => v.severity === 'error');
  return new AnnotationPlugin({
    pluginName: AnnotationPlugin.NAME,
    success: !hasErrors,
    violations,
    metadata: {
      'cdk:annotations': 'true',
    },
  });
}

/**
 * Annotations have IDs in two places:
 *
 * - Warnings have `[ack:<id>]` in the message.
 * - Errors have `(<namespace>::<id>)` in the message.
 *
 * Separate the rule name from the rest of the description.
 */
function splitDescriptionAndId(message: string): { message: string; ruleName?: string } {
  const ackMatch = message.match(/\[ack: ([^\]]+)\]/);
  if (ackMatch) {
    // The annotation warning ID might contain `::` which is special in validation IDs. Escape it.
    // The `Validations.of().addWarning()` API already added an `Annotation::` prefix, that we need
    // to maintain.
    const annotationPrefix = ackMatch[1].startsWith('Annotation::') ? 'Annotation::' : '';
    const ruleName = ackMatch[1].slice(annotationPrefix.length).replace(/::/g, '_');

    return {
      message: message.replace(ackMatch[0], '').trim(),
      ruleName: `${annotationPrefix}${ruleName}`,
    };
  }

  const idMatch = message.match(/\(([^()]+::[^()]+)\)$/);
  if (idMatch) {
    return { message: message.replace(idMatch[0], '').trim(), ruleName: idMatch[1] };
  }

  return { message };
}
