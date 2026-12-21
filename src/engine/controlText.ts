// `controlValueText` lives with the control math (./interaction/controls.ts): its users then reach that module, so the
// app bundles the two in one chunk (scripts/site/input-layer.ts). This path stays for the scripts that import it.
export { controlValueText } from './interaction/controls'
