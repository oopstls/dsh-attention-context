// Audit trail. Every function added from now on that changes data records what it did here.

/** Append { at, event, ...fields } to store.audit; event is "<module>.<action>". */
export function audit(store, event, fields = {}) {
  store.audit ??= []
  const entry = { at: store.now().toISOString(), event, ...fields }
  store.audit.push(entry)
  return entry
}
