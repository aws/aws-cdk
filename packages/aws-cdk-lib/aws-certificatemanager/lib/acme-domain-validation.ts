import type { Construct } from 'constructs';
import type { AcmeDomainValidationReference, IAcmeDomainValidationRef, IAcmeEndpointRef } from './certificatemanager.generated';
import { CfnAcmeDomainValidation } from './certificatemanager.generated';
import type { IResource } from '../../core';
import { Annotations, Resource, ValidationError } from '../../core';
import { addConstructMetadata } from '../../core/lib/metadata-resource';
import { lit } from '../../core/lib/private/literal-string';
import { propertyInjectable } from '../../core/lib/prop-injectable';
import type { IHostedZoneRef } from '../../interfaces/generated/aws-route53-interfaces.generated';

/**
 * A domain validation of an ACME endpoint
 */
export interface IAcmeDomainValidation extends IResource, IAcmeDomainValidationRef {
  /**
   * The ARN of the domain validation.
   *
   * @attribute
   */
  readonly acmeDomainValidationArn: string;
}

/**
 * Options for DNS prevalidation of a domain on an ACME endpoint
 */
export interface AcmeDnsPrevalidationOptions {
  /**
   * The Route 53 hosted zone in which ACM creates the DNS validation record.
   *
   * IMPORTANT: If `hostedZone` is not specified, the DNS validation record
   * must be created manually before ACM can validate the domain. The stack
   * deployment waits until the domain is validated, so create the record while
   * the deployment is in progress.
   *
   * @default - the DNS validation record must be created manually
   */
  readonly hostedZone?: IHostedZoneRef;

  /**
   * Whether certificates may be issued for the exact domain name.
   *
   * ACM applies the default when this flag is not set, even if other domain
   * scope flags are set. At least one of `allowExactDomain`, `allowSubdomains`
   * and `allowWildcards` must be enabled.
   *
   * @default true
   */
  readonly allowExactDomain?: boolean;

  /**
   * Whether certificates may be issued for subdomains of the domain name,
   * for example `api.example.com` for `example.com`.
   *
   * ACM applies the default when this flag is not set, even if other domain
   * scope flags are set.
   *
   * @default false
   */
  readonly allowSubdomains?: boolean;

  /**
   * Whether wildcard certificates may be issued for the domain name,
   * for example `*.example.com` for `example.com`.
   *
   * ACM applies the default when this flag is not set, even if other domain
   * scope flags are set.
   *
   * @default false
   */
  readonly allowWildcards?: boolean;
}

/**
 * How ACM validates a domain before it pre-approves the domain on an ACME endpoint
 */
export abstract class AcmeDomainPrevalidation {
  /**
   * Validate the domain with a DNS record.
   */
  public static dns(options: AcmeDnsPrevalidationOptions = {}): AcmeDomainPrevalidation {
    return new DnsAcmeDomainPrevalidation(options);
  }

  /**
   * Render the prevalidation options, and add warnings and validations to the domain validation.
   *
   * @internal
   */
  public abstract _bind(scope: Construct): CfnAcmeDomainValidation.PrevalidationOptionsProperty;
}

class DnsAcmeDomainPrevalidation extends AcmeDomainPrevalidation {
  constructor(private readonly options: AcmeDnsPrevalidationOptions) {
    super();
  }

  public _bind(scope: Construct): CfnAcmeDomainValidation.PrevalidationOptionsProperty {
    if (!this.options.hostedZone) {
      Annotations.of(scope).addWarningV2('@aws-cdk/aws-certificatemanager:acmeDomainValidationWithoutHostedZone',
        'no hostedZone is specified, so the DNS validation record must be created manually. The stack deployment waits until the domain is validated');
    }
    validateDomainScope(scope, this.options);
    return {
      dnsPrevalidation: {
        hostedZoneId: this.options.hostedZone?.hostedZoneRef.hostedZoneId,
        domainScope: renderDomainScope(this.options),
      },
    };
  }
}

/**
 * Options for pre-approving a domain on an ACME endpoint
 */
export interface AcmeDomainValidationOptions {
  /**
   * The domain name to validate, for example `example.com`.
   */
  readonly domainName: string;

  /**
   * How ACM validates the domain.
   *
   * @default AcmeDomainPrevalidation.dns()
   */
  readonly prevalidation?: AcmeDomainPrevalidation;

  /**
   * Tags applied to the domain validation.
   *
   * @default - no tags
   */
  readonly tags?: { [key: string]: string };
}

/**
 * Properties for a domain validation of an ACME endpoint
 */
export interface AcmeDomainValidationProps extends AcmeDomainValidationOptions {
  /**
   * The ACME endpoint the domain is pre-approved for.
   */
  readonly endpoint: IAcmeEndpointRef;
}

const ACME_DOMAIN_VALIDATION_SYMBOL = Symbol.for('@aws-cdk/aws-certificatemanager.AcmeDomainValidation');

/**
 * Pre-approves a domain for certificate issuance through an ACME endpoint
 *
 * ACME clients can only request certificates for domains that are validated
 * on the endpoint. DNS validation uses a DNS record, which ACM creates for you
 * when a Route 53 hosted zone is provided.
 *
 * @resource AWS::CertificateManager::AcmeDomainValidation
 * @see https://docs.aws.amazon.com/acm/latest/userguide/acm-acme-domain-validation.html
 */
@propertyInjectable
export class AcmeDomainValidation extends Resource implements IAcmeDomainValidation {
  /**
   * Uniquely identifies this class.
   */
  public static readonly PROPERTY_INJECTION_ID: string = 'aws-cdk-lib.aws-certificatemanager.AcmeDomainValidation';

  /**
   * Checks whether `x` is a domain validation of an ACME endpoint created with the `AcmeDomainValidation` construct.
   *
   * Use this instead of `instanceof`.
   */
  public static isAcmeDomainValidation(x: any): x is AcmeDomainValidation {
    return x !== null && typeof x === 'object' && ACME_DOMAIN_VALIDATION_SYMBOL in x;
  }

  /**
   * Import an existing domain validation by its ARN.
   */
  public static fromAcmeDomainValidationArn(scope: Construct, id: string, acmeDomainValidationArn: string): IAcmeDomainValidation {
    class Import extends Resource implements IAcmeDomainValidation {
      public readonly acmeDomainValidationArn = acmeDomainValidationArn;
      public readonly acmeDomainValidationRef = { acmeDomainValidationArn };
    }

    return new Import(scope, id, { environmentFromArn: acmeDomainValidationArn });
  }

  /**
   * The ARN of the domain validation.
   *
   * @attribute
   */
  public readonly acmeDomainValidationArn: string;

  constructor(scope: Construct, id: string, props: AcmeDomainValidationProps) {
    super(scope, id);
    Object.defineProperty(this, ACME_DOMAIN_VALIDATION_SYMBOL, { value: true });
    // Enhanced CDK Analytics Telemetry
    addConstructMetadata(this, props);

    const prevalidation = props.prevalidation ?? AcmeDomainPrevalidation.dns();

    const resource = new CfnAcmeDomainValidation(this, 'Resource', {
      acmeEndpointArn: props.endpoint.acmeEndpointRef.acmeEndpointArn,
      domainName: props.domainName,
      prevalidationOptions: prevalidation._bind(this),
      tags: props.tags && Object.keys(props.tags).length > 0 ? Object.entries(props.tags).map(([key, value]) => ({ key, value })) : undefined,
    });

    this.acmeDomainValidationArn = resource.attrArn;
  }

  public get acmeDomainValidationRef(): AcmeDomainValidationReference {
    return { acmeDomainValidationArn: this.acmeDomainValidationArn };
  }
}

function validateDomainScope(scope: Construct, options: AcmeDnsPrevalidationOptions): void {
  const allowExactDomain = options.allowExactDomain ?? true;
  const allowSubdomains = options.allowSubdomains ?? false;
  const allowWildcards = options.allowWildcards ?? false;
  if (!allowExactDomain && !allowSubdomains && !allowWildcards) {
    throw new ValidationError(lit`AcmeDomainScopeNoneEnabled`, `at least one of allowExactDomain, allowSubdomains and allowWildcards must be enabled (an unset allowExactDomain defaults to true, an unset allowSubdomains or allowWildcards defaults to false), got allowExactDomain: ${JSON.stringify(options.allowExactDomain)}, allowSubdomains: ${JSON.stringify(options.allowSubdomains)}, allowWildcards: ${JSON.stringify(options.allowWildcards)}`, scope);
  }
}

function renderDomainScope(options: AcmeDnsPrevalidationOptions): CfnAcmeDomainValidation.DomainScopeProperty | undefined {
  if (options.allowExactDomain === undefined && options.allowSubdomains === undefined && options.allowWildcards === undefined) {
    return undefined;
  }
  return {
    exactDomain: renderEnabled(options.allowExactDomain),
    subdomains: renderEnabled(options.allowSubdomains),
    wildcards: renderEnabled(options.allowWildcards),
  };
}

function renderEnabled(value?: boolean): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return value ? 'ENABLED' : 'DISABLED';
}
