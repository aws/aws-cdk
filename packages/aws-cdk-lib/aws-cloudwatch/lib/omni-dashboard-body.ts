import * as fs from 'fs';
import type { Construct } from 'constructs';
import * as cdk from '../../core';
import { lit } from '../../core/lib/helpers-internal';

/**
 * The result of binding an `OmniDashboardBody`.
 */
export interface OmniDashboardBodyConfig {
  /**
   * The dashboard body as a JSON string. May contain tokens.
   */
  readonly json: string;
}

/**
 * The body of an `OmniDashboard`: a JSON document that CloudWatch Omni interprets.
 *
 * The body format is defined by the service. The construct passes the JSON through as given, so
 * any panel the service accepts can be used. During synthesis, template validation requires a JSON
 * object whose only top-level property is a `panels` array.
 */
export abstract class OmniDashboardBody {
  /**
   * A body given as a JSON string.
   *
   * @param json - The dashboard body as a JSON string
   */
  public static fromString(json: string): OmniDashboardBody {
    return new StringBody(json);
  }

  /**
   * A body given as an object, serialized to JSON.
   *
   * Values in the object may be tokens, such as resource attributes.
   *
   * @param body - The dashboard body
   */
  public static fromObject(body: { [key: string]: any }): OmniDashboardBody {
    return new ObjectBody(body);
  }

  /**
   * A body read from a JSON file when the dashboard is defined.
   *
   * @param filePath - The path of the file. A relative path is resolved from the current working
   * directory, so build it from `__dirname` to make it independent of where the app runs.
   */
  public static fromFile(filePath: string): OmniDashboardBody {
    return new FileBody(filePath);
  }

  /**
   * Produce the JSON string for a dashboard in the given scope.
   *
   * @param scope - The dashboard that uses the body
   */
  public abstract bind(scope: Construct): OmniDashboardBodyConfig;
}

class StringBody extends OmniDashboardBody {
  constructor(private readonly json: string) {
    super();
  }

  public bind(_scope: Construct): OmniDashboardBodyConfig {
    return { json: this.json };
  }
}

class ObjectBody extends OmniDashboardBody {
  constructor(private readonly body: { [key: string]: any }) {
    super();
  }

  public bind(scope: Construct): OmniDashboardBodyConfig {
    return { json: cdk.Stack.of(scope).toJsonString(this.body) };
  }
}

class FileBody extends OmniDashboardBody {
  constructor(private readonly filePath: string) {
    super();
  }

  public bind(scope: Construct): OmniDashboardBodyConfig {
    if (!fs.statSync(this.filePath, { throwIfNoEntry: false })?.isFile()) {
      throw new cdk.ValidationError(lit`OmniDashboardBodyFileInvalid`,
        `dashboard body file ${JSON.stringify(this.filePath)} does not exist or is not a file; pass the path of a JSON file`, scope);
    }
    return { json: fs.readFileSync(this.filePath, 'utf-8') };
  }
}
