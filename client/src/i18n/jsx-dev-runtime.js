import { Fragment, jsxDEV as dev } from 'react/jsx-dev-runtime';
import { shown } from './props.js';
export { Fragment };
export const jsxDEV = (t, p, ...rest) => dev(t, shown(t, p), ...rest);
