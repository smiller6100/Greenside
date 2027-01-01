// Minimal React shim so the REAL useRound hook can run under Node for a client-lifecycle test.
// No re-render model is needed: the hook drives GPS consent through refs + a WebSocket, which is
// exactly what we exercise. useState returns a mutable holder; useEffect runs once.
export function useRef(init) { return { current: init }; }
export function useState(init) { const box = { v: init }; const set = (x) => { box.v = typeof x === "function" ? x(box.v) : x; }; return [init, set]; }
export function useCallback(fn) { return fn; }
export function useEffect(fn) { try { const c = fn(); if (typeof c === "function") useEffect._cleanups.push(c); } catch (e) { /* */ } }
useEffect._cleanups = [];
export function useMemo(fn) { return fn(); }
export default { useRef, useState, useCallback, useEffect, useMemo };
