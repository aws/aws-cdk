import { CfnDBClusterParameterGroup, CfnDBParameterGroup } from 'aws-cdk-lib/aws-neptune';
import type { IResource } from 'aws-cdk-lib/core';
import { Resource } from 'aws-cdk-lib/core';
import { addConstructMetadata } from 'aws-cdk-lib/core/lib/metadata-resource';
import { propertyInjectable } from 'aws-cdk-lib/core/lib/prop-injectable';
import type { Construct } from 'constructs';

/**
 * The DB parameter group family that a DB parameter group is compatible with
 */
export class ParameterGroupFamily {
  /**
   * Family used by Neptune engine versions before 1.2.0.0
   */
  public static readonly NEPTUNE_1 = new ParameterGroupFamily('neptune1');
  /**
   * Family used by Neptune engine versions 1.2.0.0 and later
   */
  public static readonly NEPTUNE_1_2 = new ParameterGroupFamily('neptune1.2');
  /**
   * Family used by Neptune engine versions 1.3.0.0 and later
   */
  public static readonly NEPTUNE_1_3 = new ParameterGroupFamily('neptune1.3');
  /**
   * Family used by Neptune engine versions 1.4.0.0 and later
   */
  public static readonly NEPTUNE_1_4 = new ParameterGroupFamily('neptune1.4');
  /**
   * Family used by Neptune engine versions 1.5.0.0 and later
   */
  public static readonly NEPTUNE_1_5 = new ParameterGroupFamily('neptune1.5');

  /**
   * Constructor for specifying a custom parameter group family
   * @param family - the family of the parameter group Neptune
   */
  public constructor(public readonly family: string) {}
}

/**
 * Properties for a parameter group
 */
interface ParameterGroupPropsBase {
  /**
   * Description for this parameter group
   *
   * @default a CDK generated description
   */
  readonly description?: string;

  /**
   * The parameters in this parameter group
   */
  readonly parameters: { [key: string]: string };

  /**
   * Parameter group family
   *
   * @default - NEPTUNE_1
   */
  readonly family?: ParameterGroupFamily;
}

/**
 * Marker class for cluster parameter group
 */
export interface ClusterParameterGroupProps extends ParameterGroupPropsBase {
  /**
   * The name of the parameter group
   *
   * @default A CDK generated name for the parameter group
   */
  readonly clusterParameterGroupName?: string;
}

/**
 * Marker class for cluster parameter group
 */
export interface ParameterGroupProps extends ParameterGroupPropsBase {
  /**
   * The name of the parameter group
   *
   * @default A CDK generated name for the parameter group
   */
  readonly parameterGroupName?: string;
}

/**
 * A parameter group
 */
export interface IClusterParameterGroup extends IResource {
  /**
   * The name of this parameter group
   */
  readonly clusterParameterGroupName: string;
}

/**
 * A cluster parameter group
 *
 * @resource AWS::Neptune::DBClusterParameterGroup
 */
@propertyInjectable
export class ClusterParameterGroup extends Resource implements IClusterParameterGroup {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = '@aws-cdk.aws-neptune-alpha.ClusterParameterGroup';

  /**
   * Imports a parameter group
   */
  public static fromClusterParameterGroupName(scope: Construct, id: string, clusterParameterGroupName: string): IClusterParameterGroup {
    class Import extends Resource implements IClusterParameterGroup {
      public readonly clusterParameterGroupName = clusterParameterGroupName;
    }
    return new Import(scope, id);
  }

  /**
   * The name of the parameter group
   */
  public readonly clusterParameterGroupName: string;

  constructor(scope: Construct, id: string, props: ClusterParameterGroupProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const resource = new CfnDBClusterParameterGroup(this, 'Resource', {
      name: props.clusterParameterGroupName,
      description: props.description || 'Cluster parameter group for neptune db cluster',
      family: (props.family ?? ParameterGroupFamily.NEPTUNE_1).family,
      parameters: props.parameters,
    });

    this.clusterParameterGroupName = resource.ref;
  }
}

/**
 * A parameter group
 */
export interface IParameterGroup extends IResource {
  /**
   * The name of this parameter group
   */
  readonly parameterGroupName: string;
}

/**
 * DB parameter group
 *
 * @resource AWS::Neptune::DBParameterGroup
 */
@propertyInjectable
export class ParameterGroup extends Resource implements IParameterGroup {
  /** Uniquely identifies this class. */
  public static readonly PROPERTY_INJECTION_ID: string = '@aws-cdk.aws-neptune-alpha.ParameterGroup';

  /**
   * Imports a parameter group
   */
  public static fromParameterGroupName(scope: Construct, id: string, parameterGroupName: string): IParameterGroup {
    class Import extends Resource implements IParameterGroup {
      public readonly parameterGroupName = parameterGroupName;
    }
    return new Import(scope, id);
  }

  /**
   * The name of the parameter group
   */
  public readonly parameterGroupName: string;

  constructor(scope: Construct, id: string, props: ParameterGroupProps) {
    super(scope, id);
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const resource = new CfnDBParameterGroup(this, 'Resource', {
      name: props.parameterGroupName,
      description: props.description || 'Instance parameter group for neptune db instances',
      family: (props.family ?? ParameterGroupFamily.NEPTUNE_1).family,
      parameters: props.parameters,
    });

    this.parameterGroupName = resource.ref;
  }
}
