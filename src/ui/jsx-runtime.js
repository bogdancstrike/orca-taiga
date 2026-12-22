// The JSX that Orca compiles imports `orca/jsx-runtime`; index.html points that name here.
import { Fragment, h } from './vendor/preact.js'
export { Fragment }
export const jsx = (type, { children, ...props }, key) => {
  if (key !== undefined) props.key = key
  return children === undefined ? h(type, props) : Array.isArray(children) ? h(type, props, ...children) : h(type, props, children)
}
export const jsxs = jsx
export const jsxDEV = jsx
