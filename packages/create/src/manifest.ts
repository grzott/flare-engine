/** Declared metadata for a `@flare-engine/create` template. */
export interface TemplateManifest {
  /** Template directory name (`blank`, `topdown`, `shmup`, ...). */
  id: string;
  /** Human-readable name shown in logs. */
  displayName: string;
  /** One-line description of what the template produces. */
  description: string;
  /** Engines required — mirrors Node/npm engines field in scaffolded package.json. */
  engines: { node: string };
  /**
   * Optional post-install script, without the package-manager prefix (e.g. `run android`).
   * The CLI prefixes the detected package manager when printing the next step.
   */
  postInstall?: string;
}

/** Built-in templates shipped inside `@flare-engine/create`. */
export const TEMPLATES: {
  blank: {
    id: string;
    displayName: string;
    description: string;
    engines: {
      node: string;
    };
    postInstall: string;
  };
  topdown: {
    id: string;
    displayName: string;
    description: string;
    engines: {
      node: string;
    };
    postInstall: string;
  };
  shmup: {
    id: string;
    displayName: string;
    description: string;
    engines: {
      node: string;
    };
    postInstall: string;
  };
} = {
  blank: {
    id: 'blank',
    displayName: 'Blank',
    description: 'Empty scene with a single sprite — smallest starting point.',
    engines: { node: '>=20' },
    postInstall: 'run android',
  },
  topdown: {
    id: 'topdown',
    displayName: 'Top-down',
    description: 'Analog player movement with tilemap collision + camera follow.',
    engines: { node: '>=20' },
    postInstall: 'run android',
  },
  shmup: {
    id: 'shmup',
    displayName: 'Shoot-em-up',
    description:
      'Auto-fire player, enemy spawner, HUD score — mirrors a minimum vertical-slice shmup.',
    engines: { node: '>=20' },
    postInstall: 'run android',
  },
} satisfies Record<string, TemplateManifest>;

export type TemplateId = keyof typeof TEMPLATES;

export function isTemplateId(value: string): value is TemplateId {
  return Object.hasOwn(TEMPLATES, value);
}
