import type { IModel } from '../model';

/**
 * The REST API's built-in Empty model
 */
export class EmptyModel implements IModel {
  public readonly modelId = 'Empty';
}

/**
 * The REST API's built-in Error model
 */
export class ErrorModel implements IModel {
  public readonly modelId = 'Error';
}
