// biome-ignore-all format: the declaration build copies these types as written, and api/ holds them with double quotes
import { createFlareComponent, type FlareComponent } from './create-flare-component';

/** A `<div>` with the Flare element options. */
export const FlareDiv: FlareComponent<"div"> = /* @__PURE__ */ createFlareComponent('div');

/** A `<span>` with the Flare element options. */
export const FlareSpan: FlareComponent<"span"> = /* @__PURE__ */ createFlareComponent('span');

/** A `<button>` with the Flare element options. With `exitOn="press"` a click plays `exit`. */
export const FlareButton: FlareComponent<"button"> = /* @__PURE__ */ createFlareComponent('button');

/** An `<img>` with the Flare element options. */
export const FlareImg: FlareComponent<"img"> = /* @__PURE__ */ createFlareComponent('img');

/** An `<li>` with the Flare element options. */
export const FlareLi: FlareComponent<"li"> = /* @__PURE__ */ createFlareComponent('li');
