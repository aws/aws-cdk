import type { ParameterValue } from '../../parameter-value';

/**
 * Render a map of primary values to the flow language's list form, under the
 * given name for the key property.
 */
function renderPrimaryValues(values: { [name: string]: ParameterValue }, nameKey: string): object[] {
  return Object.entries(values).map(([name, value]) => ({ [nameKey]: name, Value: value.jsonValue }));
}

/**
 * One lookup an `EvaluateDataTableValues` action runs against a data table.
 */
export interface DataTableQuery {
  /**
   * The name of the query, which is also the name its results are read back
   * under.
   *
   * Must be static.
   */
  readonly name: string;

  /**
   * The attributes of the matching record to return.
   *
   * Must not be empty.
   */
  readonly attributes: string[];

  /**
   * The primary attribute values that identify the record, keyed by primary
   * attribute name.
   *
   * Every query in the same action must name the same primary attributes.
   */
  readonly primaryValues: { [attributeName: string]: ParameterValue };
}

/**
 * One group of records a `ListDataTableValues` action lists, identified by
 * primary attribute values.
 */
export interface DataTableKeyGroup {
  /**
   * The name of the group, which is also the name its results are read back
   * under.
   *
   * Must be static.
   */
  readonly name: string;

  /**
   * The primary attribute values the records must have, keyed by primary
   * attribute name.
   *
   * Must not be empty.
   */
  readonly primaryValues: { [attributeName: string]: ParameterValue };
}

/**
 * The groups of records a `ListDataTableValues` action lists.
 *
 * Either a fixed list of groups, or a reference to groups built at contact
 * time.
 */
export class DataTableKeyGroups {
  /**
   * A fixed list of groups, up to 5.
   *
   * @param groups the groups to list
   */
  public static of(groups: DataTableKeyGroup[]): DataTableKeyGroups {
    return new DataTableKeyGroups(groups.map((group) => ({
      PrimaryKeyGroupName: group.name,
      PrimaryValues: renderPrimaryValues(group.primaryValues, 'Name'),
    })));
  }

  /**
   * Groups read at contact time, in the flow language's
   * `[{ PrimaryKeyGroupName, PrimaryValues: [{ Name, Value }] }]` form.
   *
   * @param value a reference to the groups; Amazon Connect Customer rejects a literal here
   */
  public static fromValue(value: ParameterValue): DataTableKeyGroups {
    return new DataTableKeyGroups(value.jsonValue);
  }

  private readonly json: unknown;

  private constructor(json: unknown) {
    this.json = json;
  }

  /**
   * Render these groups to their flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderKeyGroups(): any {
    return this.json;
  }
}

/**
 * The value an `UpsertDataTableValues` action writes to one attribute.
 */
export class DataTableValue {
  /**
   * Write the attribute's default value, as defined on the data table.
   */
  public static readonly DEFAULT = new DataTableValue(undefined);

  /**
   * Write `value`.
   *
   * @param value the value to write; a literal or a reference
   */
  public static of(value: ParameterValue): DataTableValue {
    return new DataTableValue(value);
  }

  private readonly value?: ParameterValue;

  private constructor(value: ParameterValue | undefined) {
    this.value = value;
  }

  /**
   * Render this value for the attribute `name`.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   *
   * @param name the attribute the value is written to
   */
  public renderAttribute(name: string): object {
    return this.value === undefined
      ? { Name: name, UseDefaultValue: true }
      : { Name: name, Value: this.value.jsonValue };
  }
}

/**
 * One record an `UpsertDataTableValues` action writes.
 */
export interface DataTableUpsertGroup {
  /**
   * A name for the record's group.
   *
   * Must be static.
   *
   * @default - the group is unnamed
   */
  readonly name?: string;

  /**
   * The primary attribute values that identify the record, keyed by primary
   * attribute name.
   *
   * At least one of `primaryValues` and `attributes` must be set.
   *
   * @default - no primary values
   */
  readonly primaryValues?: { [attributeName: string]: ParameterValue };

  /**
   * The attribute values to write, keyed by attribute name.
   *
   * @default - no attributes are written
   */
  readonly attributes?: { [attributeName: string]: DataTableValue };
}

/**
 * The records an `UpsertDataTableValues` action writes.
 *
 * Either a fixed list, or a reference to records built at contact time.
 */
export class DataTableUpsertGroups {
  /**
   * A fixed list of records. Up to 25 values may be written across all of them.
   *
   * @param groups the records to write
   */
  public static of(groups: DataTableUpsertGroup[]): DataTableUpsertGroups {
    return new DataTableUpsertGroups(groups.map((group) => {
      const json: { [key: string]: unknown } = {};
      if (group.name !== undefined) {
        json.PrimaryKeyGroupName = group.name;
      }
      if (group.primaryValues !== undefined) {
        json.PrimaryValues = renderPrimaryValues(group.primaryValues, 'Name');
      }
      if (group.attributes !== undefined) {
        json.Attributes = Object.entries(group.attributes).map(([name, value]) => value.renderAttribute(name));
      }
      return json;
    }));
  }

  /**
   * Records read at contact time, in the flow language's
   * `DataTableUpsertAttributes` form.
   *
   * @param value a reference to the records; Amazon Connect Customer rejects a literal here
   */
  public static fromValue(value: ParameterValue): DataTableUpsertGroups {
    return new DataTableUpsertGroups(value.jsonValue);
  }

  private readonly json: unknown;

  private constructor(json: unknown) {
    this.json = json;
  }

  /**
   * Render these records to their flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderUpsertGroups(): any {
    return this.json;
  }
}

/**
 * Which version of a data table an `UpsertDataTableValues` action writes to.
 */
export class DataTableLockVersion {
  /**
   * Write to the latest version, whatever it is when the contact runs.
   */
  public static readonly LATEST = new DataTableLockVersion('LATEST');

  /**
   * Write only if the table is still at `version`, so a concurrent change is
   * not overwritten.
   *
   * @param version the lock version; a literal or a reference
   */
  public static of(version: ParameterValue): DataTableLockVersion {
    return new DataTableLockVersion(version.jsonValue);
  }

  /**
   * The lock version as rendered in the flow language.
   */
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}
