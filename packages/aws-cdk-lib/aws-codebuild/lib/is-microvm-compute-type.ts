import { ComputeType } from './compute-type';

export function isMicrovmComputeType(computeType: ComputeType): boolean {
  const microvmComputeTypes = Object.values(ComputeType).filter(value => value.startsWith('BUILD_MICROVM'));
  return microvmComputeTypes.includes(computeType);
}
