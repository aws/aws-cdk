import type { Construct } from 'constructs';
import type * as ecr from '../../../aws-ecr';
import type { ContainerDefinition } from '../container-definition';
import type { ContainerImageConfig } from '../container-image';
import { ContainerImage } from '../container-image';

/**
 * An image from an Amazon ECR repository.
 */
export class EcrImage extends ContainerImage {
  /**
   * The image name. Images in Amazon ECR repositories can be specified by either using the full registry/repository:tag or
   * `registry/repository@digest`.
   *
   * For example, 012345678910.dkr.ecr.<region-name>.amazonaws.com/<repository-name>:latest or
   * `012345678910.dkr.ecr.<region-name>.amazonaws.com/<repository-name>@sha256:94afd1f2e64d908bc90dbca0035a5b567EXAMPLE`.
   */
  public readonly imageName: string;

  /**
   * Constructs a new instance of the EcrImage class.
   */
  constructor(private readonly repository: ecr.IRepository, private readonly tagOrDigest: string) {
    super();

    this.imageName = this.repository.repositoryUriForTagOrDigest(this.tagOrDigest);
  }

  public bind(_scope: Construct, containerDefinition: ContainerDefinition): ContainerImageConfig {
    this.repository.grantPull(containerDefinition.taskDefinition.obtainExecutionRole());

    return {
      imageName: this.imageName,
    };
  }
}
