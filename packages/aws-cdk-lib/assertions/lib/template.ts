import * as path from 'path';
import * as fs from 'fs-extra';
import { Match } from './match';
import { Matcher } from './matcher';
import { findConditions, hasCondition } from './private/conditions';
import { checkTemplateForCyclicDependencies } from './private/cyclic';
import { AssertionError } from './private/error';
import { findMappings, hasMapping } from './private/mappings';
import { findOutputs, hasOutput } from './private/outputs';
import { findParameters, hasParameter } from './private/parameters';
import { allResources, allResourcesProperties, countResources, countResourcesProperties, findResources, getResourceId, hasResource, hasResourceProperties } from './private/resources';
import type { Template as TemplateType } from './private/template';
import type { Stack } from '../../core';
import { Stage } from '../../core';

/**
 * Suite of assertions that can be run on a CDK stack.
 * Typically used, as part of unit tests, to validate that the rendered
 * CloudFormation template has expected resources and properties.
 */
export class Template {
  /**
   * Base your assertions on the CloudFormation template synthesized by a CDK `Stack`.
   * @param stack - the CDK Stack to run assertions on
   * @param templateParsingOptions - Optional param to configure template parsing behavior, such as disregarding circular
   * dependencies.
   */
  public static fromStack(stack: Stack, templateParsingOptions?: TemplateParsingOptions): Template {
    return new Template(toTemplate(stack), templateParsingOptions);
  }

  /**
   * Base your assertions from an existing CloudFormation template formatted as an in-memory
   * JSON object.
   * @param template - the CloudFormation template formatted as a nested set of records
   * @param templateParsingOptions - Optional param to configure template parsing behavior, such as disregarding circular
   * dependencies.
   */
  public static fromJSON(template: { [key: string] : any }, templateParsingOptions?: TemplateParsingOptions): Template {
    return new Template(template, templateParsingOptions);
  }

  /**
   * Base your assertions from an existing CloudFormation template formatted as a
   * JSON string.
   * @param template - the CloudFormation template in
   * @param templateParsingOptions - Optional param to configure template parsing behavior, such as disregarding circular
   * dependencies.
   */
  public static fromString(template: string, templateParsingOptions?: TemplateParsingOptions): Template {
    return new Template(JSON.parse(template), templateParsingOptions);
  }

  private readonly template: TemplateType;

  private constructor(template: { [key: string]: any }, templateParsingOptions: TemplateParsingOptions = {}) {
    this.template = template as TemplateType;
    if (!templateParsingOptions.skipCyclicalDependenciesCheck) {
      checkTemplateForCyclicDependencies(this.template);
    }
  }

  /**
   * The CloudFormation template deserialized into an object.
   */
  public toJSON(): { [key: string]: any } {
    return this.template;
  }

  /**
   * Assert that the given number of resources of the given type exist in the
   * template.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param count - number of expected instances
   */
  public resourceCountIs(type: string, count: number): void {
    const counted = countResources(this.template, type);
    if (counted !== count) {
      throw new AssertionError(`Expected ${count} resources of type ${type} but found ${counted}`);
    }
  }

  /**
   * Assert that the number of resources of the given type satisfies a matcher.
   * @param type the resource type; ex: `AWS::S3::Bucket`
   * @param matcher the matcher to apply to the resource count
   */
  public resourceCountMatches(type: string, matcher: Matcher): void {
    const counted = countResources(this.template, type);
    const result = matcher.test(counted);
    if (result.hasFailed()) {
      throw new AssertionError([
        `Resource count for ${type} (${counted}) did not match:`,
        ...result.toHumanStrings(),
      ].join('\n'));
    }
  }

  /**
   * Assert that the given number of resources of the given type and properties exists in the
   * CloudFormation template.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param props - the 'Properties' section of the resource as should be expected in the template.
   * @param count - number of expected instances
   */
  public resourcePropertiesCountIs(type: string, props: any, count: number): void {
    const counted = countResourcesProperties(this.template, type, props);
    if (counted !== count) {
      throw new AssertionError(`Expected ${count} resources of type ${type} but found ${counted}`);
    }
  }

  /**
   * Assert that a resource of the given type and properties exists in the
   * CloudFormation template.
   * By default, performs partial matching on the `Properties` key of the resource, via the
   * `Match.objectLike()`. To configure different behavior, use other matchers in the `Match` class.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param props - the 'Properties' section of the resource as should be expected in the template.
   */
  public hasResourceProperties(type: string, props: any): void {
    const matchError = hasResourceProperties(this.template, type, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Assert that a resource of the given type and given definition exists in the
   * CloudFormation template.
   * By default, performs partial matching on the resource, via the `Match.objectLike()`.
   * To configure different behavior, use other matchers in the `Match` class.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param props - the entire definition of the resource as should be expected in the template.
   */
  public hasResource(type: string, props: any): void {
    const matchError = hasResource(this.template, type, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Get the set of matching resources of a given type and properties in the CloudFormation template.
   * @param type - the type to match in the CloudFormation template
   * @param props - by default, matches all resources with the given type.
   * When a literal is provided, performs a partial match via `Match.objectLike()`.
   * Use the `Match` APIs to configure a different behaviour.
   */
  public findResources(type: string, props: any = {}): { [key: string]: { [key: string]: any } } {
    return findResources(this.template, type, props);
  }

  /**
   * Get the Resource ID of a matching resource, expects only to find one match.
   * Throws AssertionError if none or multiple resources were found.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param props - by default, matches all resources with the given type.
   * @returns The resource id of the matched resource.
   * Performs a partial match via `Match.objectLike()`.
   */
  public getResourceId(type: string, props: any = {}): string {
    const { resourceId, matchError } = getResourceId(this.template, type, props);

    if (matchError) {
      throw new AssertionError(matchError);
    }

    if (!resourceId) {
      throw new AssertionError('unexpected: resourceId was undefined');
    }

    return resourceId;
  }

  /**
   * Assert that all resources of the given type contain the given definition in the
   * CloudFormation template.
   * By default, performs partial matching on the resource, via the `Match.objectLike()`.
   * To configure different behavior, use other matchers in the `Match` class.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param props - the entire definition of the resources as they should be expected in the template.
   */
  public allResources(type: string, props: any): void {
    const matchError = allResources(this.template, type, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Assert that all resources of the given type contain the given properties
   * CloudFormation template.
   * By default, performs partial matching on the `Properties` key of the resource, via the
   * `Match.objectLike()`. To configure different behavior, use other matchers in the `Match` class.
   * @param type - the resource type; ex: `AWS::S3::Bucket`
   * @param props - the 'Properties' section of the resource as should be expected in the template.
   */
  public allResourcesProperties(type: string, props: any): void {
    const matchError = allResourcesProperties(this.template, type, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Assert that a Parameter with the given properties exists in the CloudFormation template.
   * By default, performs partial matching on the parameter, via the `Match.objectLike()`.
   * To configure different behavior, use other matchers in the `Match` class.
   * @param logicalId - the name of the parameter, provide `'*'` to match all parameters in the template.
   * @param props - the parameter as should be expected in the template.
   */
  public hasParameter(logicalId: string, props: any): void {
    const matchError = hasParameter(this.template, logicalId, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Get the set of matching Parameters that match the given properties in the CloudFormation template.
   * @param logicalId - the name of the parameter, provide `'*'` to match all parameters in the template.
   * @param props - by default, matches all Parameters in the template.
   * When a literal object is provided, performs a partial match via `Match.objectLike()`.
   * Use the `Match` APIs to configure a different behaviour.
   */
  public findParameters(logicalId: string, props: any = {}): { [key: string]: { [key: string]: any } } {
    return findParameters(this.template, logicalId, props);
  }

  /**
   * Assert that an Output with the given properties exists in the CloudFormation template.
   * By default, performs partial matching on the resource, via the `Match.objectLike()`.
   * To configure different behavior, use other matchers in the `Match` class.
   * @param logicalId - the name of the output, provide `'*'` to match all outputs in the template.
   * @param props - the output as should be expected in the template.
   */
  public hasOutput(logicalId: string, props: any): void {
    const matchError = hasOutput(this.template, logicalId, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Get the set of matching Outputs that match the given properties in the CloudFormation template.
   * @param logicalId - the name of the output, provide `'*'` to match all outputs in the template.
   * @param props - by default, matches all Outputs in the template.
   * When a literal object is provided, performs a partial match via `Match.objectLike()`.
   * Use the `Match` APIs to configure a different behaviour.
   */
  public findOutputs(logicalId: string, props: any = {}): { [key: string]: { [key: string]: any } } {
    return findOutputs(this.template, logicalId, props);
  }

  /**
   * Assert that a Mapping with the given properties exists in the CloudFormation template.
   * By default, performs partial matching on the resource, via the `Match.objectLike()`.
   * To configure different behavior, use other matchers in the `Match` class.
   * @param logicalId - the name of the mapping, provide `'*'` to match all mappings in the template.
   * @param props - the output as should be expected in the template.
   */
  public hasMapping(logicalId: string, props: any): void {
    const matchError = hasMapping(this.template, logicalId, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Get the set of matching Mappings that match the given properties in the CloudFormation template.
   * @param logicalId - the name of the mapping, provide `'*'` to match all mappings in the template.
   * @param props - by default, matches all Mappings in the template.
   * When a literal object is provided, performs a partial match via `Match.objectLike()`.
   * Use the `Match` APIs to configure a different behaviour.
   */
  public findMappings(logicalId: string, props: any = {}): { [key: string]: { [key: string]: any } } {
    return findMappings(this.template, logicalId, props);
  }

  /**
   * Assert that a Condition with the given properties exists in the CloudFormation template.
   * By default, performs partial matching on the resource, via the `Match.objectLike()`.
   * To configure different behavior, use other matchers in the `Match` class.
   * @param logicalId - the name of the mapping, provide `'*'` to match all conditions in the template.
   * @param props - the output as should be expected in the template.
   */
  public hasCondition(logicalId: string, props: any): void {
    const matchError = hasCondition(this.template, logicalId, props);
    if (matchError) {
      throw new AssertionError(matchError);
    }
  }

  /**
   * Get the set of matching Conditions that match the given properties in the CloudFormation template.
   * @param logicalId - the name of the condition, provide `'*'` to match all conditions in the template.
   * @param props - by default, matches all Conditions in the template.
   * When a literal object is provided, performs a partial match via `Match.objectLike()`.
   * Use the `Match` APIs to configure a different behaviour.
   */
  public findConditions(logicalId: string, props: any = {}): { [key: string]: { [key: string]: any } } {
    return findConditions(this.template, logicalId, props);
  }

  /**
   * Assert that the CloudFormation template matches the given value
   * @param expected - the expected CloudFormation template as key-value pairs.
   */
  public templateMatches(expected: any): void {
    const matcher = Matcher.isMatcher(expected) ? expected : Match.objectLike(expected);
    const result = matcher.test(this.template);

    if (result.hasFailed()) {
      throw new AssertionError([
        'Template did not match as expected. The following mismatches were found:',
        ...result.toHumanStrings().map(s => `\t${s}`),
      ].join('\n'));
    }
  }
}

/**
 * Options to configure template parsing behavior, such as disregarding circular
 * dependencies.
 */
export interface TemplateParsingOptions {
  /**
   * If set to true, will skip checking for cyclical / circular dependencies. Should be set to false other than for
   * templates that are valid despite containing cycles, such as unprocessed transform stacks.
   *
   * @default false
   */
  readonly skipCyclicalDependenciesCheck?: boolean;
}

function toTemplate(stack: Stack): any {
  const stage = Stage.of(stack);
  if (!Stage.isStage(stage)) {
    throw new AssertionError('unexpected: all stacks must be part of a Stage or an App');
  }

  const assembly = stage.synth();
  if (stack.nestedStackParent) {
    // if this is a nested stack (it has a parent), then just read the template as a string
    return JSON.parse(fs.readFileSync(path.join(assembly.directory, stack.templateFile)).toString('utf-8'));
  }
  return assembly.getStackArtifact(stack.artifactId).template;
}
