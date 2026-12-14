import { Fragment, jsx as one, jsxs as many } from 'react/jsx-runtime';
import { shown } from './props.js';
export { Fragment };
export const jsx = (t, p, k) => one(t, shown(t, p), k);
export const jsxs = (t, p, k) => many(t, shown(t, p), k);
