// FIXME: copied from `ckd-assets`, because this tool needs to read the asset manifest aswell.
import * as fs from 'fs';
import * as path from 'path';
import type { AssetManifest, AwsDestination, DockerImageDestination, DockerImageSource, FileDestination, FileSource } from '../../../cloud-assembly-schema';
import { Manifest } from '../../../cloud-assembly-schema';
import { UnscopedValidationError } from '../../../core';
import { lit } from '../../../core/lib/private/literal-string';

/**
 * A manifest of assets
 */
export class AssetManifestReader {
  /**
   * The default name of the asset manifest in a cdk.out directory
   */
  public static readonly DEFAULT_FILENAME = 'assets.json';

  /**
   * Load an asset manifest from the given file
   */
  public static fromFile(fileName: string): AssetManifestReader {
    try {
      const obj = Manifest.loadAssetManifest(fileName);

      return new AssetManifestReader(path.dirname(fileName), obj);
    } catch (e: any) {
      throw new UnscopedValidationError(lit`CannotReadAssetManifest`, `Cannot read asset manifest '${fileName}': ${e.message}`);
    }
  }

  /**
   * Load an asset manifest from the given file or directory
   * If the argument given is a directory, the default asset file name will be used.
   * @param filePath - Path to load an asset manifest from.
   */
  public static fromPath(filePath: string): AssetManifestReader {
    let st;
    try {
      st = fs.statSync(filePath);
    } catch (e: any) {
      throw new UnscopedValidationError(lit`CannotReadAssetManifest`, `Cannot read asset manifest at '${filePath}': ${e.message}`);
    }
    if (st.isDirectory()) {
      return AssetManifestReader.fromFile(path.join(filePath, AssetManifestReader.DEFAULT_FILENAME));
    }
    return AssetManifestReader.fromFile(filePath);
  }

  /**
   * The directory where the manifest was found
   */
  public readonly directory: string;

  constructor(directory: string, private readonly manifest: AssetManifest) {
    this.directory = directory;
  }

  /**
   * Select a subset of assets and destinations from this manifest.
   *
   * Only assets with at least 1 selected destination are retained.
   *
   * If selection is not given, everything is returned.
   */
  public select(selection?: DestinationPattern[]): AssetManifestReader {
    if (selection === undefined) { return this; }

    const ret: AssetManifest & Required<Pick<AssetManifest, AssetType>>
      = { version: this.manifest.version, dockerImages: {}, files: {} };

    for (const assetType of ASSET_TYPES) {
      for (const [assetId, asset] of Object.entries(this.manifest[assetType] || {})) {
        const filteredDestinations = filterDict(
          asset.destinations,
          (_, destId) => selection.some(sel => sel.matches(new DestinationIdentifier(assetId, destId))));

        if (Object.keys(filteredDestinations).length > 0) {
          ret[assetType][assetId] = {
            ...asset,
            destinations: filteredDestinations,
          };
        }
      }
    }

    return new AssetManifestReader(this.directory, ret);
  }

  /**
   * Describe the asset manifest as a list of strings
   */
  public list(): string[] {
    return [
      ...describeAssets('file', this.manifest.files || {}),
      ...describeAssets('docker-image', this.manifest.dockerImages || {}),
    ];

    function describeAssets(type: string, assets: Record<string, { source: any; destinations: Record<string, any> }>): string[] {
      const ret = new Array<string>();
      for (const [assetId, asset] of Object.entries(assets || {})) {
        ret.push(`${assetId} ${type} ${JSON.stringify(asset.source)}`);

        const destStrings = Object.entries(asset.destinations).map(([destId, dest]) => ` ${assetId}:${destId} ${JSON.stringify(dest)}`);
        ret.push(...prefixTreeChars(destStrings, '  '));
      }
      return ret;
    }
  }

  /**
   * List of assets, splat out to destinations
   */
  public get entries(): IManifestEntry[] {
    return [
      ...makeEntries(this.manifest.files || {}, FileManifestEntry),
      ...makeEntries(this.manifest.dockerImages || {}, DockerImageManifestEntry),
    ];

    function makeEntries<A, B, C>(
      assets: Record<string, AssetLike<A, B>>,
      ctor: new (id: DestinationIdentifier, source: A, destination: B, displayName?: string) => C): C[] {
      const ret = new Array<C>();
      for (const [assetId, asset] of Object.entries(assets)) {
        for (const [destId, destination] of Object.entries(asset.destinations)) {
          ret.push(new ctor(new DestinationIdentifier(assetId, destId), asset.source, destination, asset.displayName));
        }
      }
      return ret;
    }
  }
}

/**
 * A data structure that has the general shape of an asset in the asset manifest
 */
interface AssetLike<A, B> {
  readonly source: A;
  readonly destinations: Record<string, B>;
  readonly displayName?: string;
}

type AssetType = 'files' | 'dockerImages';

const ASSET_TYPES: AssetType[] = ['files', 'dockerImages'];

/**
 * A single asset from an asset manifest'
 */
export interface IManifestEntry {
  /**
   * The identifier of the asset
   */
  readonly id: DestinationIdentifier;

  /**
   * The type of asset
   */
  readonly type: string;

  /**
   * Type-dependent source data
   */
  readonly genericSource: unknown;

  /**
   * Type-dependent destination data
   */
  readonly destination: AwsDestination;

  /**
   * A display name for this asset manifest entry, if given
   */
  readonly displayName?: string;
}

/**
 * A manifest entry for a file asset
 */
export class FileManifestEntry implements IManifestEntry {
  public readonly genericSource: unknown;
  public readonly type = 'file';

  constructor(
    /** Identifier for this asset */
    public readonly id: DestinationIdentifier,
    /** Source of the file asset */
    public readonly source: FileSource,
    /** Destination for the file asset */
    public readonly destination: FileDestination,
    /** Display name for the file asset */
    public readonly displayName?: string,
  ) {
    this.genericSource = source;
  }
}

/**
 * A manifest entry for a docker image asset
 */
export class DockerImageManifestEntry implements IManifestEntry {
  public readonly genericSource: unknown;
  public readonly type = 'docker-image';

  constructor(
    /** Identifier for this asset */
    public readonly id: DestinationIdentifier,
    /** Source of the file asset */
    public readonly source: DockerImageSource,
    /** Destination for the file asset */
    public readonly destination: DockerImageDestination,
    /** Display name for the file asset */
    public readonly displayName?: string,
  ) {
    this.genericSource = source;
  }
}

/**
 * Identify an asset destination in an asset manifest
 */
export class DestinationIdentifier {
  /**
   * Identifies the asset, by source.
   */
  public readonly assetId: string;

  /**
   * Identifies the destination where this asset will be published
   */
  public readonly destinationId: string;

  constructor(assetId: string, destinationId: string) {
    this.assetId = assetId;
    this.destinationId = destinationId;
  }

  /**
   * Return a string representation for this asset identifier
   */
  public toString(): string {
    return this.destinationId ? `${this.assetId}:${this.destinationId}` : this.assetId;
  }
}

function filterDict<A>(xs: Record<string, A>, pred: (x: A, key: string) => boolean): Record<string, A> {
  const ret: Record<string, A> = {};
  for (const [key, value] of Object.entries(xs)) {
    if (pred(value, key)) {
      ret[key] = value;
    }
  }
  return ret;
}

/**
 * A filter pattern for a destination identifier
 */
export class DestinationPattern {
  /**
   * Parse a ':'-separated string into an asset/destination identifier
   * @param s - The ':'-separated string that is to be parsed.
   */
  public static parse(s: string): DestinationPattern {
    if (!s) { throw new UnscopedValidationError(lit`EmptyStringValidDestination`, 'Empty string is not a valid destination identifier'); }
    const parts = s.split(':').map(x => x !== '*' ? x : undefined);
    if (parts.length === 1) { return new DestinationPattern(parts[0]); }
    if (parts.length === 2) { return new DestinationPattern(parts[0] || undefined, parts[1] || undefined); }
    throw new UnscopedValidationError(lit`AssetIdentifierContainMost`, `Asset identifier must contain at most 2 ':'-separated parts, got '${s}'`);
  }

  /**
   * Identifies the asset, by source.
   */
  public readonly assetId?: string;

  /**
   * Identifies the destination where this asset will be published
   */
  public readonly destinationId?: string;

  constructor(assetId?: string, destinationId?: string) {
    this.assetId = assetId;
    this.destinationId = destinationId;
  }

  /**
   * Whether or not this pattern matches the given identifier
   */
  public matches(id: DestinationIdentifier): boolean {
    return (this.assetId === undefined || this.assetId === id.assetId)
      && (this.destinationId === undefined || this.destinationId === id.destinationId);
  }

  /**
   * Return a string representation for this asset identifier
   */
  public toString(): string {
    return `${this.assetId ?? '*'}:${this.destinationId ?? '*'}`;
  }
}

/**
 * Prefix box-drawing characters to make lines look like a hanging tree
 */
function prefixTreeChars(xs: string[], prefix = ''): string[] {
  const ret = new Array<string>();
  for (let i = 0; i < xs.length; i++) {
    const isLast = i === xs.length - 1;
    const boxChar = isLast ? '└' : '├';
    ret.push(`${prefix}${boxChar}${xs[i]}`);
  }
  return ret;
}
