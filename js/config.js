// Listes communes a tous les projets. Libelles dans js/i18n.js (tool.*, sev.*, st.*).
export const TYPES = {
  crack: { line: true },
  zone: { line: true, closed: true },
  leak: {},
  spall: {},
  lip: {},
  other: {},
};

export const STATUS = ['open', 'repair', 'closed'];
// Infiltration (spec. 02425) : classes de debit, de sec a ecoulement.
export const FLOW = ['dry', 'damp', 'drip', 'flow'];
export const LEGACY_STATUS = { Ouvert: 'open', 'En réparation': 'repair', Clos: 'closed' };
