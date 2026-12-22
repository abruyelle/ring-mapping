// Ecran PC de creation et de modification du projet, en 7 etapes, avec controles et apercu en direct.
// Il produit le meme fichier projet que l'import : le controle final passe par normalizeProject.
import { FORMAT, normalizeProject } from './project.js';
import { prefs, t as tr } from './i18n.js';

const FT_PER_M = 3937 / 1200;
const STEPS = ['projet', 'anneau', 'types', 'tunnels', 'rfr', 'trace', 'export'];
const TRACE = 5;
const LAST = 6;
const MATS = ['concrete', 'fiber', 'other'];
const MAT_COLOR = { concrete: 'var(--type-a)', fiber: 'var(--type-b)', other: 'var(--wz-type-u)' };
const ID_OK = /^[\w-]{1,40}$/;

const TXT = {
  fr: {
    sub: 'Ring Mapping · projet', 'title.new': 'Nouveau projet', 'title.edit': 'Modifier le projet', open: 'Ouvrir un fichier projet', close: 'Fermer',
    's.projet': 'Projet', 's.anneau': 'Anneau', 's.types': 'Types d’anneau', 's.tunnels': 'Tunnels', 's.rfr': 'Guidage RFR', 's.trace': 'Tracé 3D', 's.export': 'Vérifier et enregistrer',
    'st.ok': 'OK', 'st.warn': 'À voir', 'st.err': 'À corriger', 'st.opt': 'Optionnel', 'st.ready': 'Prêt', prev: '← Précédent', next: 'Suivant →', optional: 'optionnel',
    'e.name': 'Donnez un nom au projet.', 'e.idUsed': 'Un projet {id} existe déjà sur ce PC. Un projet peut contenir plusieurs tunnels : ouvrez-le pour en ajouter un, ou changez le nom.',
    'e.circ': 'La circonférence doit être un nombre positif.', 'e.taper': 'Le biseau de clé doit être positif ou nul.', 'e.keys': 'Le nombre de positions de clé doit être un entier.',
    'e.segMin': 'Il faut au moins 3 segments.', 'e.segName': 'Chaque segment doit avoir un nom.', 'e.segDup': 'Deux segments portent le même nom.',
    'e.segDeg': 'Chaque angle de segment doit être positif.', 'e.segSum': 'La somme des angles fait {s}° au lieu de 360°.',
    'w.taper': 'Le biseau paraît grand par rapport à la circonférence : vérifiez l’unité.',
    'w.geo': 'Projet déjà utilisé : changer l’unité, la circonférence, les segments ou les positions de clé change la place des défauts déjà relevés.',
    'e.typeMin': 'Il faut au moins un type d’anneau.', 'e.typeCode': 'Chaque type a besoin d’un code sans espace.', 'e.typeDup': 'Deux types portent le même code.', 'e.typeW': 'Chaque largeur doit être un nombre positif.',
    'e.tunMin': 'Il faut au moins un tunnel.', 'e.tunDup': 'Deux tunnels ont le même identifiant.',
    'e.tunId': 'Tunnel {t} : identifiant obligatoire, lettres, chiffres, - ou _ seulement.', 'e.tunName': 'Tunnel {t} : nom obligatoire.',
    'e.tunTotal': 'Tunnel {t} : nombre d’anneaux invalide.', 'e.planEmpty': 'Tunnel {t} : le plan des types est vide.',
    'e.planRange': 'Tunnel {t} : un numéro d’anneau du plan est hors limites.', 'e.planDup': 'Tunnel {t} : deux changements de type au même anneau.',
    'e.planType': 'Tunnel {t} : le plan utilise un type qui n’existe pas.', 'w.planStart': 'Tunnel {t} : le plan ne commence pas à l’anneau 1.',
    'e.client': 'Tunnel {t} : Client Chainage de l’anneau 1 illisible (ex. 175+94.52 ou 17594.52).', 'w.client': 'Tunnel {t} : Client Chainage de l’anneau 1 vide : le Client Chainage ne s’affichera pas (seul le Tunnel Chainage du RFR).',
    'w.tunGone': 'Tunnel {t} retiré : ses anneaux et défauts déjà relevés ne seront plus affichés.',
    'e.rfrCols': 'Les quatre colonnes du RFR doivent être renseignées.', 'e.rfrMissing': 'Colonnes absentes du fichier lu : {c}.', 'w.rfrNone': 'Aucun RFR lu : les noms de colonnes n’ont pas pu être vérifiés.',
    'e.axisPts': 'Le tracé doit contenir au moins 2 points.', 'w.axisStart': 'Tunnel {t} : sans abscisse de départ, il n’apparaîtra pas en 3D.',
    'e.final': 'Le fichier ne passe pas le contrôle de l’app : {m}',
    'lead.projet': 'Le nom donne l’identifiant du projet ; l’unité s’applique aux longueurs (circonférence, largeurs) ; le biseau de clé, donné par type d’anneau, se saisit en pouces (projet en pieds) ou en mm (projet en mètres). Le chaînage du guidage reste en mètres.',
    'f.name': 'Nom du projet', 'f.unit': 'Unité des longueurs', 'u.ft': 'Pieds US (ft)', 'u.m': 'Mètres (m)', 'f.id': 'Identifiant du projet : {id}',
    'f.idKept': 'Identifiant du projet : {id} (conservé, pour garder les données déjà relevées)',
    'lead.anneau': 'Les angles se comptent depuis la crown, dans le sens horaire vu face à l’avancement. La clé est le premier segment de la liste ; les autres suivent dans l’ordre où ils sont posés autour de l’anneau.',
    'f.circ': 'Circonférence intérieure ({u})', 'f.taper': 'Biseau de clé ({u})', 'h.taper': '0 si clé droite', 'f.keys': 'Positions de clé', 'h.keys': 'K1 à Kn, Kn à la crown', 'f.diam': 'Diamètre intérieur',
    'c.order': 'Ordre', 'c.seg': 'Segment', 'c.deg': 'Angle (°)', 'c.arc': 'Arc ({u})', key: 'clé', total: 'Total', 'b.segAdd': '+ Segment', 'b.segEven': 'Répartir 360° également',
    up: 'Monter', down: 'Descendre', del: 'Supprimer',
    'lead.types': 'Un code par type d’anneau, tel qu’il apparaît sur le plan de pose. La largeur sert à placer chaque anneau le long du tunnel ; les anneaux plus étroits sont dessinés plus fins sur la carte. Le biseau de clé peut changer d’un type à l’autre (ex. anneaux de 4 ft et de 5 ft) : 0 si clé droite.',
    'c.code': 'Code', 'c.mat': 'Matériau', 'c.width': 'Largeur ({u})', 'c.taper': 'Biseau de clé ({u})', 'c.rings': 'Anneaux', 'b.typeAdd': '+ Type', 'usedInPlan': 'Utilisé dans un plan',
    'lead.tunnels': 'Pour chaque tunnel : le nombre d’anneaux prévus et le plan des types, c’est-à-dire l’anneau à partir duquel chaque type commence. Tunnel Chainage = PM du guidage (RFR), distance depuis le démarrage du tunnelier. Client Chainage = chaînage écrit sur l’axe (son origine, ex. 10+00) : indiquez celui de l’anneau 1 et le sens, croissant ou décroissant le long de l’axe. Un projet regroupe autant de tunnels ou de sections que nécessaire (ex. 4 TBM, 14 sections) : « + Tunnel » ou « Dupliquer ».',
    'f.tbm': 'TBM / groupe', 'h.tbm': 'facultatif : regroupe les sections', 'tun.dup': 'Dupliquer', 'copy': 'copie',
    'b.openExisting': 'Ouvrir ce projet pour lui ajouter un tunnel', 'openedExisting': 'Projet « {p} » ouvert : ajoutez le tunnel avec « + Tunnel » ou « Dupliquer ».',
    'tun.del': 'Supprimer le tunnel', 'f.tunId': 'Identifiant', 'h.tunId': 'court, sans espace', 'h.tunIdKept': 'conservé : il relie les données', 'f.tunName': 'Nom affiché',
    'f.total': 'Nombre d’anneaux', 'f.client1': 'Client Chainage de l’anneau 1 ({u})', 'h.client1': 'ex. 175+94.52 ou 17594.52', 'f.clientDir': 'Sens du Client Chainage', 'dir.up': 'croissant', 'dir.down': 'décroissant', 'h.clientDir': 'le long de l’axe quand le tunnel avance', 'h.oldOffset': 'ancien décalage : {v} m', 'tun.n': 'Tunnel {n}',
    'c.from': 'À partir de l’anneau', 'c.type': 'Type', 'c.to': 'Jusqu’à', 'c.nb': 'Nb', 'b.planAdd': '+ Changement de type', 'b.planSort': 'Trier',
    'paste.sum': 'Coller le plan depuis Excel', 'paste.help': 'Deux colonnes : premier anneau, type. Une ligne par changement. Le plan actuel est remplacé.', 'b.paste': 'Remplacer le plan', 'b.tunAdd': '+ Tunnel',
    'paste.none': 'Aucune ligne « anneau, type » reconnue.', 'paste.ok': '{n} changements de type importés.',
    'lead.rfr': 'Lisez un fichier RFR du guidage pour choisir les colonnes dans la liste plutôt que de les taper. Les valeurs par défaut correspondent au format Pyxis.',
    'r.ring': 'Numéro d’anneau', 'r.pm': 'PM (chaînage, m)', 'r.keyProposed': 'Clé proposée', 'r.key': 'Clé posée (fait foi)', 'b.rfr': 'Lire un fichier RFR (.csv)',
    'rfr.info': '{f} · {c} colonnes · {n} lignes', 'rfr.empty': '(vide)', 'rfr.offset': 'Client Chainage de l’anneau {n} lu dans ce RFR (PM + valeur après RingState) : {v}', 'b.useOffset': 'Appliquer à {t}',
    'rfr.applied': 'Client Chainage de l’anneau 1 appliqué à {t} : vérifiez le sens.', 'rfr.void': 'Fichier vide.', 'rfr.pick': 'Certaines colonnes ne sont pas dans ce fichier : choisissez-les dans les listes.',
    'lead.trace': 'L’axe du tunnel sert uniquement à la vue 3D du tunnel entier. Fichier texte ou CSV, un point par ligne ; choisissez les colonnes E, N et Z. Sans tracé, la carte développée, les relevés et les exports fonctionnent normalement.',
    'b.axis': 'Lire un fichier d’axe', 'axis.info': '{f} · {n} points', 'b.axisDel': 'Retirer le tracé', col: 'Colonne {n}', 'f.e': 'Est (E)', 'f.n': 'Nord (N)', 'f.z': 'Altitude (Z)',
    'f.height': 'Hauteur de l’axe (unité de l’axe)', 'h.height': '0 si l’axe passe au centre', 'f.axisUnit': 'Unité des coordonnées de l’axe', 'f.rfrUnit': 'Unité des coordonnées du guidage (CeX, CeY, CeZ)',
    'h.scale': 'Facteur appliqué : {k}', 'u.ftS': 'Pieds US', 'u.mS': 'Mètres', 'axis.pos': 'Position de chaque tunnel sur l’axe', 'c.tunnel': 'Tunnel', 'c.start': 'Abscisse du 1er anneau ({u})', 'c.dir': 'Sens des anneaux',
    'dir.with': 'Dans le sens de l’axe', 'dir.against': 'À contre-sens', 'axis.read': '{n} points lus. Vérifiez les colonnes E, N, Z.', 'axis.bad': 'Moins de 2 lignes avec 3 nombres : fichier non reconnu.',
    'lead.export': 'Enregistrer dans l’app met le projet à jour sur ce PC. Le fichier .ringproject.json s’importe sur les téléphones et tablettes.',
    'c.step': 'Étape', 'c.state': 'État', 'c.notes': 'Remarques', 'b.saveApp': 'Enregistrer dans l’app', 'b.saveFile': 'Enregistrer le fichier projet', 'b.delete': 'Supprimer ce projet',
    'exp.errs': '{n} point(s) à corriger avant l’enregistrement.', 'exp.file': 'Nom du fichier : {f}',
    'pv.ring': 'Anneau, face à l’avancement', 'pv.key': 'Position de clé pour l’aperçu', 'lg.key': 'clé', 'lg.near': 'voisins de la clé', 'lg.other': 'autres segments',
    'pv.taper': 'Biseau de clé', 'pv.taperV': '± {v} (clé plus large côté anneau suivant)', 'pv.none': 'aucun', 'pv.dev': 'Développé', 'pv.keyAt': 'clé à {h}',
    'pv.plan': 'Plan des types', 'pv.rings': '{n} anneaux', 'pv.noTotal': 'Indiquez le nombre d’anneaux.',
    'pv.rfr': 'Contrôle du fichier lu', 'pv.rfrNone': 'Lisez un fichier RFR pour vérifier les colonnes et le pas des anneaux.', 'pv.read': 'Anneaux lus', 'pv.pitch': 'Pas médian du PM',
    'pv.match': 'Type correspondant', 'pv.gap': ' : écart, vérifiez l’unité', 'pv.offset': 'Valeur après RingState', 'pv.notFound': 'non trouvé',
    'pv.pitchNote': 'Le pas du PM (en mètres) doit correspondre à la largeur d’un type d’anneau : sinon l’unité du projet est fausse.',
    'pv.axis': 'Tracé en plan', 'pv.noAxis': 'Aucun tracé : la vue 3D du tunnel entier sera indisponible, le reste de l’app fonctionne.', 'pv.pts': 'Points', 'pv.axisLen': 'Longueur de l’axe',
    'pv.longer': ' · plus long que l’axe', 'pv.file': 'Aperçu du fichier', 'pv.start': 'début', 'pv.end': 'fin',
    'open.ok': 'Projet « {p} » ouvert.', 'open.bad': 'Ce fichier n’est pas un fichier projet Ring Mapping.', 'draft': 'Un brouillon non enregistré existe pour ce projet. Le reprendre ?',
    'confirm.close': 'Fermer sans enregistrer les changements ?', 'confirm.tunDel': 'Ce tunnel existe déjà : ses anneaux et défauts ne seront plus affichés. Le retirer ?',
  },
  en: {
    sub: 'Ring Mapping · project', 'title.new': 'New project', 'title.edit': 'Edit project', open: 'Open a project file', close: 'Close',
    's.projet': 'Project', 's.anneau': 'Ring', 's.types': 'Ring types', 's.tunnels': 'Tunnels', 's.rfr': 'RFR guidance', 's.trace': '3D alignment', 's.export': 'Check and save',
    'st.ok': 'OK', 'st.warn': 'Check', 'st.err': 'Fix', 'st.opt': 'Optional', 'st.ready': 'Ready', prev: '← Previous', next: 'Next →', optional: 'optional',
    'e.name': 'Give the project a name.', 'e.idUsed': 'A project {id} already exists on this PC. A project can hold several tunnels: open it to add one, or change the name.',
    'e.circ': 'The circumference must be a positive number.', 'e.taper': 'The key taper must be zero or positive.', 'e.keys': 'The number of key positions must be a whole number.',
    'e.segMin': 'At least 3 segments are needed.', 'e.segName': 'Each segment needs a name.', 'e.segDup': 'Two segments have the same name.',
    'e.segDeg': 'Each segment angle must be positive.', 'e.segSum': 'Angles add up to {s}° instead of 360°.',
    'w.taper': 'The taper looks large compared with the circumference: check the unit.',
    'w.geo': 'Project already in use: changing the unit, circumference, segments or key positions moves the defects already recorded.',
    'e.typeMin': 'At least one ring type is needed.', 'e.typeCode': 'Each type needs a code without spaces.', 'e.typeDup': 'Two types have the same code.', 'e.typeW': 'Each width must be a positive number.',
    'e.tunMin': 'At least one tunnel is needed.', 'e.tunDup': 'Two tunnels have the same id.',
    'e.tunId': 'Tunnel {t}: id required, letters, digits, - or _ only.', 'e.tunName': 'Tunnel {t}: name required.',
    'e.tunTotal': 'Tunnel {t}: invalid ring count.', 'e.planEmpty': 'Tunnel {t}: the type plan is empty.',
    'e.planRange': 'Tunnel {t}: a ring number in the plan is out of range.', 'e.planDup': 'Tunnel {t}: two type changes at the same ring.',
    'e.planType': 'Tunnel {t}: the plan uses a type that does not exist.', 'w.planStart': 'Tunnel {t}: the plan does not start at ring 1.',
    'e.client': 'Tunnel {t}: ring 1 Client Chainage unreadable (e.g. 175+94.52 or 17594.52).', 'w.client': 'Tunnel {t}: ring 1 Client Chainage blank: Client Chainage will not show (only the RFR Tunnel Chainage).',
    'w.tunGone': 'Tunnel {t} removed: its rings and defects already recorded will no longer be shown.',
    'e.rfrCols': 'All four RFR columns must be filled in.', 'e.rfrMissing': 'Columns missing from the file read: {c}.', 'w.rfrNone': 'No RFR read: column names could not be checked.',
    'e.axisPts': 'The alignment needs at least 2 points.', 'w.axisStart': 'Tunnel {t}: without a start position it will not appear in 3D.',
    'e.final': 'The file fails the app check: {m}',
    'lead.projet': 'The name gives the project id; the unit applies to lengths (circumference, widths); the key taper, given per ring type, is entered in inches (feet project) or mm (meter project). Guidance chainage stays in meters.',
    'f.name': 'Project name', 'f.unit': 'Length unit', 'u.ft': 'US feet (ft)', 'u.m': 'Meters (m)', 'f.id': 'Project id: {id}',
    'f.idKept': 'Project id: {id} (kept, so data already recorded stays linked)',
    'lead.anneau': 'Angles are measured from the crown, clockwise facing the drive direction. The key is the first segment in the list; the others follow in the order they sit around the ring.',
    'f.circ': 'Inner circumference ({u})', 'f.taper': 'Key taper ({u})', 'h.taper': '0 for a straight key', 'f.keys': 'Key positions', 'h.keys': 'K1 to Kn, Kn at the crown', 'f.diam': 'Inner diameter',
    'c.order': 'Order', 'c.seg': 'Segment', 'c.deg': 'Angle (°)', 'c.arc': 'Arc ({u})', key: 'key', total: 'Total', 'b.segAdd': '+ Segment', 'b.segEven': 'Split 360° evenly',
    up: 'Move up', down: 'Move down', del: 'Delete',
    'lead.types': 'One code per ring type, as shown on the ring build plan. The width places each ring along the tunnel; narrower rings are drawn thinner on the map. The key taper can differ between types (e.g. 4 ft and 5 ft rings): 0 for a straight key.',
    'c.code': 'Code', 'c.mat': 'Material', 'c.width': 'Width ({u})', 'c.taper': 'Key taper ({u})', 'c.rings': 'Rings', 'b.typeAdd': '+ Type', 'usedInPlan': 'Used in a plan',
    'lead.tunnels': 'For each tunnel: the planned ring count and the type plan, i.e. the ring where each type starts. Tunnel Chainage = guidance PM (RFR), distance from the TBM launch. Client Chainage = chainage written on the alignment (from its origin, e.g. 10+00): enter the one of ring 1 and the direction, increasing or decreasing along the alignment. A project groups as many tunnels or sections as needed (e.g. 4 TBMs, 14 sections): “+ Tunnel” or “Duplicate”.',
    'f.tbm': 'TBM / group', 'h.tbm': 'optional: groups the sections', 'tun.dup': 'Duplicate', 'copy': 'copy',
    'b.openExisting': 'Open this project to add a tunnel', 'openedExisting': 'Project “{p}” opened: add the tunnel with “+ Tunnel” or “Duplicate”.',
    'tun.del': 'Delete tunnel', 'f.tunId': 'Id', 'h.tunId': 'short, no spaces', 'h.tunIdKept': 'kept: it links the data', 'f.tunName': 'Display name',
    'f.total': 'Ring count', 'f.client1': 'Ring 1 Client Chainage ({u})', 'h.client1': 'e.g. 175+94.52 or 17594.52', 'f.clientDir': 'Client Chainage direction', 'dir.up': 'increasing', 'dir.down': 'decreasing', 'h.clientDir': 'along the alignment as the tunnel advances', 'h.oldOffset': 'old offset: {v} m', 'tun.n': 'Tunnel {n}',
    'c.from': 'From ring', 'c.type': 'Type', 'c.to': 'To', 'c.nb': 'Count', 'b.planAdd': '+ Type change', 'b.planSort': 'Sort',
    'paste.sum': 'Paste the plan from Excel', 'paste.help': 'Two columns: first ring, type. One line per change. The current plan is replaced.', 'b.paste': 'Replace the plan', 'b.tunAdd': '+ Tunnel',
    'paste.none': 'No “ring, type” line recognized.', 'paste.ok': '{n} type changes imported.',
    'lead.rfr': 'Read a guidance RFR file to pick the columns from a list instead of typing them. Defaults match the Pyxis format.',
    'r.ring': 'Ring number', 'r.pm': 'PM (chainage, m)', 'r.keyProposed': 'Proposed key', 'r.key': 'Built key (authoritative)', 'b.rfr': 'Read an RFR file (.csv)',
    'rfr.info': '{f} · {c} columns · {n} lines', 'rfr.empty': '(empty)', 'rfr.offset': 'Ring {n} Client Chainage read in this RFR (PM + value after RingState): {v}', 'b.useOffset': 'Apply to {t}',
    'rfr.applied': 'Ring 1 Client Chainage applied to {t}: check the direction.', 'rfr.void': 'Empty file.', 'rfr.pick': 'Some columns are not in this file: pick them from the lists.',
    'lead.trace': 'The tunnel axis is only used by the 3D view of the whole tunnel. Text or CSV file, one point per line; pick the E, N and Z columns. Without it, the map, records and exports work normally.',
    'b.axis': 'Read an axis file', 'axis.info': '{f} · {n} points', 'b.axisDel': 'Remove the alignment', col: 'Column {n}', 'f.e': 'East (E)', 'f.n': 'North (N)', 'f.z': 'Elevation (Z)',
    'f.height': 'Axis height (axis unit)', 'h.height': '0 if the axis runs through the center', 'f.axisUnit': 'Axis coordinate unit', 'f.rfrUnit': 'Guidance coordinate unit (CeX, CeY, CeZ)',
    'h.scale': 'Factor applied: {k}', 'u.ftS': 'US feet', 'u.mS': 'Meters', 'axis.pos': 'Position of each tunnel on the axis', 'c.tunnel': 'Tunnel', 'c.start': 'Position of ring 1 on the axis ({u})', 'c.dir': 'Ring direction',
    'dir.with': 'Along the axis', 'dir.against': 'Against the axis', 'axis.read': '{n} points read. Check the E, N, Z columns.', 'axis.bad': 'Fewer than 2 lines with 3 numbers: file not recognized.',
    'lead.export': 'Save in the app updates the project on this PC. The .ringproject.json file is imported on phones and tablets.',
    'c.step': 'Step', 'c.state': 'State', 'c.notes': 'Notes', 'b.saveApp': 'Save in the app', 'b.saveFile': 'Save the project file', 'b.delete': 'Delete this project',
    'exp.errs': '{n} item(s) to fix before saving.', 'exp.file': 'File name: {f}',
    'pv.ring': 'Ring, facing the drive', 'pv.key': 'Key position for the preview', 'lg.key': 'key', 'lg.near': 'next to the key', 'lg.other': 'other segments',
    'pv.taper': 'Key taper', 'pv.taperV': '± {v} (key wider toward the next ring)', 'pv.none': 'none', 'pv.dev': 'Development', 'pv.keyAt': 'key at {h}',
    'pv.plan': 'Type plan', 'pv.rings': '{n} rings', 'pv.noTotal': 'Enter the ring count.',
    'pv.rfr': 'Check of the file read', 'pv.rfrNone': 'Read an RFR file to check the columns and the ring pitch.', 'pv.read': 'Rings read', 'pv.pitch': 'Median PM step',
    'pv.match': 'Matching type', 'pv.gap': ': mismatch, check the unit', 'pv.offset': 'Value after RingState', 'pv.notFound': 'not found',
    'pv.pitchNote': 'The PM step (in meters) must match the width of a ring type: otherwise the project unit is wrong.',
    'pv.axis': 'Plan view', 'pv.noAxis': 'No alignment: the 3D view of the whole tunnel will be unavailable, the rest of the app works.', 'pv.pts': 'Points', 'pv.axisLen': 'Axis length',
    'pv.longer': ' · longer than the axis', 'pv.file': 'File preview', 'pv.start': 'start', 'pv.end': 'end',
    'open.ok': 'Project “{p}” opened.', 'open.bad': 'This is not a Ring Mapping project file.', 'draft': 'An unsaved draft exists for this project. Resume it?',
    'confirm.close': 'Close without saving the changes?', 'confirm.tunDel': 'This tunnel already exists: its rings and defects will no longer be shown. Remove it?',
  },
};

const w = (k, v = {}) => (TXT[prefs.lang]?.[k] ?? TXT.fr[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n] ?? '');
const num = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(',', '.')));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString(prefs.lang === 'fr' ? 'fr-FR' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
export const slug = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
const fileName = (name) => `${(name || 'projet').replace(/[^\w -]+/g, '_')}.ringproject.json`;
const DEFAULT_RFR = { ring: 'AnnNum', pm: 'PM', keyProposed: 'CleOpt', key: 'ClePil' };
// Le biseau se saisit en petite unite (pouces pour un projet en pieds, mm en metres) ; le fichier le garde dans l'unite du projet.
const SMALL = { ft: 12, m: 1000 };
const smallUnit = (u) => (u === 'm' ? 'mm' : 'in');
const small = (v, unit) => String(+((v ?? 0) * SMALL[unit === 'm' ? 'm' : 'ft']).toFixed(6));
const taperOf = (D, t) => +((num(t.taper) ?? 0) / SMALL[D.unit]).toFixed(10); // vide = 0

export function blankDraft() {
  return {
    id: null, name: '', unit: 'ft', circumference: '', keyPositions: '12',
    segments: ['K', 'S1', 'S2', 'S3', 'S4', 'S5'].map((name) => ({ name, deg: '60' })),
    types: [{ code: 'A', material: 'concrete', width: '', taper: '0' }],
    tunnels: [{ id: 'T1', name: 'Tunnel 1', tbm: '', total: '', offsetM: '', clientStart: '', clientDir: 1, axisStart: '', axisDir: 1, plan: [['1', 'A']] }],
    rfr: { ...DEFAULT_RFR }, rfrSample: null, axisSrc: null, previewKey: 12, step: 0, base: null,
  };
}

// Projet (format du fichier) vers brouillon editable. base garde l'etat d'origine pour les avertissements.
export function draftOf(p, name = '') {
  const sc = p.axis?.coordScale ?? 1;
  const ft = Math.abs(sc - FT_PER_M) < 1e-6;
  const m = Math.abs(sc - 1 / FT_PER_M) < 1e-6;
  return {
    ...blankDraft(), id: p.id ?? null, name: p.name ?? '', unit: p.unit === 'm' ? 'm' : 'ft',
    circumference: String(p.circumference ?? ''), keyPositions: String(p.keyPositions ?? 12),
    segments: (p.segments ?? []).map((s) => ({ name: String(s.name), deg: String(s.deg) })),
    types: Object.entries(p.ringTypes ?? {}).map(([code, v]) => ({ code, material: MATS.includes(v.material) ? v.material : 'other', width: String(v.width), taper: small(v.keyTaper ?? p.keyTaper, p.unit) })),
    tunnels: (p.tunnels ?? []).map((t) => ({
      id: String(t.id), name: String(t.name), tbm: t.tbm ?? '', total: String(t.total), offsetM: t.offsetM == null ? '' : String(t.offsetM),
      clientStart: t.clientStart == null ? '' : String(t.clientStart), clientDir: t.clientDir < 0 ? -1 : t.clientStart == null && t.axisDir < 0 ? -1 : 1,
      axisStart: t.axisStart == null ? '' : String(t.axisStart), axisDir: t.axisDir < 0 ? -1 : 1, plan: (t.plan ?? []).map(([a, b]) => [String(a), String(b)]), kept: !!p.id,
    })),
    rfr: { ...DEFAULT_RFR, ...p.rfr },
    axisSrc: p.axis?.points?.length ? {
      name, rows: p.axis.points, cols: [0, 1, 2],
      unit: ft ? 'ft' : m ? 'm' : p.unit === 'm' ? 'm' : 'ft', rfrUnit: ft ? 'm' : m ? 'ft' : p.unit === 'm' ? 'm' : 'ft', height: String(p.axis.height ?? 0),
    } : null,
    base: p.id ? { unit: p.unit, circumference: p.circumference, keyPositions: p.keyPositions, segments: p.segments, tunnels: p.tunnels.map((t) => t.id) } : null,
  };
}

// --- regles -------------------------------------------------------------------
const projectId = (D) => D.id ?? slug(D.name || '');
const rfrLines = (text) => text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
const rfrSep = (line) => (line.includes(';') ? ';' : ',');
const rfrHead = (text) => {
  const l = rfrLines(text);
  return l.length ? l[0].split(rfrSep(l[0])).map((s) => s.trim()) : [];
};

function axisPoints(D) {
  if (!D.axisSrc) return [];
  const [ce, cn, cz] = D.axisSrc.cols;
  return D.axisSrc.rows.filter((r) => [ce, cn, cz].every((c) => Number.isFinite(r[c]))).map((r) => [r[ce], r[cn], r[cz]]);
}
function coordScale(D) {
  const { unit: a, rfrUnit: r } = D.axisSrc;
  return a === r ? 1 : a === 'ft' ? FT_PER_M : 1 / FT_PER_M;
}

export function buildProject(D) {
  const ringTypes = {};
  // Biseau du projet = celui du premier type ; un type ne porte le sien que s'il differe (fichier lisible par les anciennes versions).
  const keyTaper = D.types.length ? taperOf(D, D.types[0]) : 0;
  for (const t of D.types) {
    const tp = taperOf(D, t);
    ringTypes[t.code.trim()] = { material: t.material, width: num(t.width), ...(Math.abs(tp - keyTaper) > 1e-12 ? { keyTaper: tp } : {}) };
  }
  const withAxis = !!D.axisSrc;
  return {
    format: FORMAT, version: 1, id: projectId(D) || 'projet', name: D.name.trim(), unit: D.unit,
    circumference: num(D.circumference), keyTaper, keyPositions: num(D.keyPositions),
    segments: D.segments.map((s) => ({ name: s.name.trim(), deg: num(s.deg) })),
    ringTypes,
    tunnels: D.tunnels.map((t) => ({
      id: t.id.trim(), name: t.name.trim(), ...(t.tbm?.trim() ? { tbm: t.tbm.trim() } : {}), total: num(t.total), offsetM: num(t.offsetM),
      ...(String(t.clientStart ?? '').trim() ? { clientStart: chainage(t.clientStart, D.unit), clientDir: t.clientDir < 0 ? -1 : 1 } : {}),
      plan: t.plan.map(([a, b]) => [num(a), b]).sort((x, y) => x[0] - y[0]),
      ...(withAxis && Number.isFinite(num(t.axisStart)) ? { axisStart: num(t.axisStart), axisDir: t.axisDir < 0 ? -1 : 1 } : {}),
    })),
    rfr: { ...D.rfr },
    ...(withAxis ? { axis: { height: num(D.axisSrc.height) ?? 0, coordScale: coordScale(D), points: axisPoints(D) } } : {}),
  };
}

// Projet enregistre : date de modification, pour qu'il remplace l'ancien sur les autres appareils.
const stamped = (D) => normalizeProject({ ...buildProject(D), updatedAt: new Date().toISOString() });

// Messages par etape. otherIds : identifiants des autres projets de l'appareil.
export function check(D, otherIds = []) {
  const out = STEPS.map(() => ({ err: [], warn: [] }));
  const E = (i, k, v) => out[i].err.push(w(k, v));
  const W = (i, k, v) => out[i].warn.push(w(k, v));
  if (!D.name.trim()) E(0, 'e.name');
  else if (!D.id && otherIds.includes(projectId(D))) E(0, 'e.idUsed', { id: projectId(D) });
  const circ = num(D.circumference);
  const kp = num(D.keyPositions);
  if (!(circ > 0)) E(1, 'e.circ');
  if (!(Number.isInteger(kp) && kp >= 1)) E(1, 'e.keys');
  const segs = D.segments;
  if (segs.length < 3) E(1, 'e.segMin');
  if (segs.some((s) => !s.name.trim())) E(1, 'e.segName');
  if (new Set(segs.map((s) => s.name.trim())).size !== segs.length) E(1, 'e.segDup');
  if (segs.some((s) => !(num(s.deg) > 0))) E(1, 'e.segDeg');
  const sum = segs.reduce((a, s) => a + (num(s.deg) || 0), 0);
  if (Math.abs(sum - 360) > 0.01) E(1, 'e.segSum', { s: fmt(sum, 2) });
  const b = D.base;
  if (b && (b.unit !== D.unit || b.circumference !== circ || b.keyPositions !== kp
    || JSON.stringify(b.segments) !== JSON.stringify(segs.map((s) => ({ name: s.name.trim(), deg: num(s.deg) }))))) W(1, 'w.geo');

  const codes = D.types.map((t) => t.code.trim());
  if (!D.types.length) E(2, 'e.typeMin');
  if (codes.some((c) => !c || /\s/.test(c))) E(2, 'e.typeCode');
  if (new Set(codes).size !== codes.length) E(2, 'e.typeDup');
  if (D.types.some((t) => !(num(t.width) > 0))) E(2, 'e.typeW');
  if (D.types.some((t) => !(taperOf(D, t) >= 0))) E(2, 'e.taper');
  else if (circ > 0 && D.types.some((t) => taperOf(D, t) > circ * 0.05)) W(2, 'w.taper');

  if (!D.tunnels.length) E(3, 'e.tunMin');
  const ids = D.tunnels.map((t) => t.id.trim());
  if (new Set(ids).size !== ids.length) E(3, 'e.tunDup');
  for (const t of D.tunnels) {
    const v = { t: t.name || t.id || '?' };
    const total = num(t.total);
    if (!ID_OK.test(t.id.trim())) E(3, 'e.tunId', v);
    if (!t.name.trim()) E(3, 'e.tunName', v);
    if (!(Number.isInteger(total) && total >= 1)) E(3, 'e.tunTotal', v);
    if (!t.plan.length) E(3, 'e.planEmpty', v);
    const froms = t.plan.map(([a]) => num(a));
    if (froms.some((a) => !Number.isInteger(a) || a < 1 || (total && a > total))) E(3, 'e.planRange', v);
    if (new Set(froms).size !== froms.length) E(3, 'e.planDup', v);
    if (t.plan.some(([, l]) => !codes.includes(l))) E(3, 'e.planType', v);
    if (froms.length && Math.min(...froms) !== 1) W(3, 'w.planStart', v);
    if (String(t.clientStart ?? '').trim() === '') W(3, 'w.client', v);
    else if (!Number.isFinite(chainage(t.clientStart, D.unit))) E(3, 'e.client', v);
  }
  for (const id of b?.tunnels ?? []) if (!ids.includes(id)) W(3, 'w.tunGone', { t: id });

  const cols = Object.values(D.rfr);
  if (cols.some((c) => !String(c).trim())) E(4, 'e.rfrCols');
  if (D.rfrSample) {
    const head = rfrHead(D.rfrSample.text);
    const missing = cols.filter((c) => !head.includes(c));
    if (missing.length) E(4, 'e.rfrMissing', { c: missing.join(', ') });
  } else W(4, 'w.rfrNone');

  if (D.axisSrc) {
    if (axisPoints(D).length < 2) E(TRACE, 'e.axisPts');
    for (const t of D.tunnels) if (!Number.isFinite(num(t.axisStart))) W(TRACE, 'w.axisStart', { t: t.name || t.id });
  }
  // Derniere barriere : les memes regles que l'import dans l'app.
  if (out.every((r) => !r.err.length)) {
    try {
      normalizeProject(buildProject(D));
    } catch (e) {
      out[LAST].err.push(w('e.final', { m: tr(e.message) }));
    }
  }
  return out;
}

// --- apercus --------------------------------------------------------------------
function bounds(D, key) {
  const kp = num(D.keyPositions) || 12;
  const degs = D.segments.map((s) => num(s.deg) || 0);
  const total = degs.reduce((a, b) => a + b, 0) || 360;
  const k = 360 / total; // apercu lisible meme si la somme est fausse
  let centre = (key % kp) * (360 / kp);
  if (centre >= 180) centre -= 360;
  const b = [centre - (degs[0] * k) / 2];
  degs.forEach((d, i) => b.push(b[i] + d * k));
  return b;
}
const clockOf = (deg) => {
  const h = Math.round((((deg % 360) + 360) % 360) / 30) % 12;
  return (h === 0 ? 12 : h) + ' h';
};

function ringSVG(D) {
  const cx = 170;
  const cy = 165;
  const R = 128;
  const r = 98;
  const P = (rad, a) => [cx + rad * Math.sin((a * Math.PI) / 180), cy - rad * Math.cos((a * Math.PI) / 180)];
  const kp = Math.max(1, Math.min(48, num(D.keyPositions) || 12));
  const key = Math.min(D.previewKey, kp);
  const b = bounds(D, key);
  const n = D.segments.length;
  let s = `<svg viewBox="0 0 340 330" role="img" aria-label="K${key}">`;
  s += `<circle cx="${cx}" cy="${cy}" r="${R + 3}" fill="none" stroke="var(--line)"/>`;
  for (let i = 0; i < n; i++) {
    const [a1, a2] = [b[i], b[i + 1]];
    const large = a2 - a1 > 180 ? 1 : 0;
    const [[x1, y1], [x2, y2], [x3, y3], [x4, y4]] = [P(R, a1), P(R, a2), P(r, a2), P(r, a1)];
    const fill = i === 0 ? 'var(--accent)' : i === 1 || i === n - 1 ? 'var(--seg-b)' : 'var(--seg)';
    s += `<path d="M${x1} ${y1}A${R} ${R} 0 ${large} 1 ${x2} ${y2}L${x3} ${y3}A${r} ${r} 0 ${large} 0 ${x4} ${y4}Z" fill="${fill}" stroke="var(--surface)" stroke-width="2"/>`;
    const [tx, ty] = P((R + r) / 2, (a1 + a2) / 2);
    s += `<text x="${tx}" y="${ty + 4}" text-anchor="middle" font-family="Consolas,monospace" font-size="12" font-weight="600" fill="${i === 0 ? 'var(--accent-fg)' : 'var(--fg)'}">${esc(D.segments[i].name)}</text>`;
  }
  for (let k = 1; k <= kp; k++) {
    const [x, y] = P(r - 12, (k % kp) * (360 / kp));
    s += `<circle cx="${x}" cy="${y}" r="${k === key ? 4.5 : 2.2}" fill="${k === key ? 'var(--accent)' : 'var(--seg-line)'}"/>`;
  }
  for (const [a, t] of [[0, '12 h · crown'], [90, '3 h'], [180, '6 h · invert'], [270, '9 h']]) {
    const [x, y] = P(R + 18, a);
    s += `<text x="${x}" y="${y + 4}" text-anchor="${a === 90 ? 'start' : a === 270 ? 'end' : 'middle'}" font-size="11.5" fill="var(--muted)">${t}</text>`;
  }
  s += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-family="var(--display)" font-size="22" font-weight="700" fill="var(--fg)">K${key}</text>`;
  s += `<text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="11.5" fill="var(--muted)">${esc(w('pv.keyAt', { h: clockOf((key % kp) * (360 / kp)) }))}</text>`;
  return s + '</svg>';
}

function runs(t) {
  const total = num(t.total) || 0;
  const plan = t.plan.map(([a, b]) => [num(a), b]).filter(([a]) => Number.isInteger(a)).sort((x, y) => x[0] - y[0]);
  return plan.map(([a, l], i) => ({ from: Math.max(1, a), to: i + 1 < plan.length ? plan[i + 1][0] - 1 : total, code: l })).filter((r) => r.to >= r.from);
}
const typeOf = (D, code) => D.types.find((t) => t.code.trim() === code);

function stripSVG(D, t) {
  const total = num(t.total) || 0;
  if (!total) return `<p class="empty small">${w('pv.noTotal')}</p>`;
  const W = 330;
  const x0 = 4;
  const X = (n) => x0 + ((n - 1) / total) * (W - 8);
  const maxW = Math.max(...D.types.map((x) => num(x.width) || 0));
  let s = `<svg viewBox="0 0 ${W} 58" role="img" aria-label="${esc(t.name)}">`;
  for (const r of runs(t)) {
    const ty = typeOf(D, r.code);
    const narrow = ty && num(ty.width) < maxW;
    const [xa, xb] = [X(r.from), X(r.to + 1)];
    s += `<rect x="${xa}" y="${narrow ? 14 : 8}" width="${Math.max(0.8, xb - xa)}" height="${narrow ? 12 : 24}" fill="${ty ? MAT_COLOR[ty.material] : 'var(--crack)'}"/>`;
    if (xb - xa > 26) s += `<text x="${(xa + xb) / 2}" y="${narrow ? 23 : 24}" text-anchor="middle" font-family="Consolas,monospace" font-size="10.5" fill="#fff">${esc(r.code)}</text>`;
  }
  s += `<text x="${x0}" y="48" font-size="11" fill="var(--muted)">1</text><text x="${W - 4}" y="48" text-anchor="end" font-size="11" fill="var(--muted)">${total}</text>`;
  return s + '</svg>';
}

const tunnelLength = (D, t) => runs(t).reduce((len, r) => len + (r.to - r.from + 1) * (num(typeOf(D, r.code)?.width) || 0), 0);

function axisSVG(D) {
  const pts = axisPoints(D);
  if (pts.length < 2) return '';
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [W, H, pad] = [330, 230, 22];
  const k = Math.min((W - 2 * pad) / (x2 - x1 || 1), (H - 2 * pad) / (y2 - y1 || 1));
  const X = (e) => pad + (e - x1) * k + (W - 2 * pad - (x2 - x1) * k) / 2;
  const Y = (n) => H - pad - (n - y1) * k - (H - 2 * pad - (y2 - y1) * k) / 2;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
  const [a, z] = [pts[0], pts[pts.length - 1]];
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(w('pv.axis'))}">
    <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="4" fill="var(--bg)" stroke="var(--line)"/>
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="${X(a[0])}" cy="${Y(a[1])}" r="4" fill="var(--fg)"/><text x="${X(a[0]) + 7}" y="${Y(a[1]) + 14}" font-size="11.5" fill="var(--fg)">${w('pv.start')}</text>
    <circle cx="${X(z[0])}" cy="${Y(z[1])}" r="4" fill="var(--surface)" stroke="var(--fg)" stroke-width="1.5"/><text x="${X(z[0]) - 8}" y="${Y(z[1]) + 16}" text-anchor="end" font-size="11.5" fill="var(--fg)">${w('pv.end')}</text>
    <path d="M${W - 20} 34V14M${W - 25} 20L${W - 20} 12L${W - 15} 20" fill="none" stroke="var(--muted)" stroke-width="1.5"/><text x="${W - 20}" y="46" text-anchor="middle" font-size="11" fill="var(--muted)">N</text>
  </svg>`;
}

function axisLength(D) {
  const p = axisPoints(D);
  let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
  return s;
}

// Chainage saisi : 175+94.52 (pieds, centaines) ou 5+362.82 (metres, kilometres), ou nombre simple.
function chainage(v, unit) {
  const s = String(v ?? '').trim().replace(/\s/g, '');
  const m = /^(-?\d+)\+(\d+(?:[.,]\d*)?)$/.exec(s);
  if (!m) return num(s);
  const sign = m[1].startsWith('-') ? -1 : 1;
  return sign * (Math.abs(Number(m[1])) * (unit === 'm' ? 1000 : 100) + Number(m[2].replace(',', '.')));
}

// Client Chainage du premier anneau du RFR (PM + valeur apres RingState, en m), dans l'unite du projet.
const rfrClient = (D, info) => (info.firstPm + info.offset) * (D.unit === 'm' ? 1 : FT_PER_M);

function rfrInfo(D) {
  if (!D.rfrSample) return null;
  const lines = rfrLines(D.rfrSample.text);
  const sep = rfrSep(lines[0]);
  const head = rfrHead(D.rfrSample.text);
  const rows = lines.slice(1).map((l) => l.split(sep));
  const ri = head.indexOf('RingState');
  const offset = ri >= 0 ? num(head[ri + 1]) : null;
  const pmI = head.indexOf(D.rfr.pm);
  const pms = pmI < 0 ? [] : rows.slice(0, 300).map((r) => num(r[pmI])).filter(Number.isFinite);
  const steps = pms.slice(1).map((v, i) => v - pms[i]).filter((v) => v > 0).sort((a, b) => a - b);
  const first = pmI >= 0 ? rows.find((r) => Number.isFinite(num(r[pmI]))) : null;
  const ringI = head.indexOf(D.rfr.ring);
  return { head, rows, offset: Number.isFinite(offset) ? offset : null, firstRing: first && ringI >= 0 ? num(first[ringI]) : null, firstPm: first ? num(first[pmI]) : null, pitch: steps.length ? steps[Math.floor(steps.length / 2)] : null, count: rows.length };
}

// --- ecran ----------------------------------------------------------------------
export class Wizard {
  /**
   * root : element vide qui recoit l'ecran. hooks : { ids() identifiants des projets de l'appareil,
   * save(project) enregistre dans l'app, remove(project), close(), notify(msg), loadDraft(), saveDraft(D | null) }.
   */
  constructor(root, hooks) {
    this.root = root;
    this.h = hooks;
    this.D = blankDraft();
    this.dirty = false;
    root.addEventListener('input', (e) => this.onInput(e));
    root.addEventListener('change', (e) => this.onChange(e));
    root.addEventListener('click', (e) => this.onClick(e));
  }

  $(id) {
    return this.root.querySelector('#wz-' + id);
  }

  async open(project) {
    let D = project ? draftOf(project) : blankDraft();
    const draft = await this.h.loadDraft();
    if (draft && (draft.id ?? null) === (D.id ?? null) && confirm(w('draft'))) D = draft;
    this.D = D;
    this.dirty = false;
    this.root.hidden = false;
    document.body.classList.add('wz-open');
    this.render();
    window.scrollTo({ top: 0 });
  }

  close(force = false) {
    if (!force && this.dirty && !confirm(w('confirm.close'))) return;
    clearTimeout(this.timer);
    if (force || this.dirty) this.h.saveDraft(null);
    this.root.hidden = true;
    document.body.classList.remove('wz-open');
    this.h.close();
  }

  others() {
    return this.h.ids().filter((id) => id !== this.D.id);
  }

  touch() {
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.h.saveDraft(this.D), 400);
  }

  render() {
    const D = this.D;
    const res = check(D, this.others());
    this.root.innerHTML = `
      <header class="wz-top">
        <div><p class="note">${w('sub')}</p><h1>${w(D.id ? 'title.edit' : 'title.new')}${D.name ? ` · ${esc(D.name)}` : ''}</h1></div>
        <div class="switch">
          <label class="btn"><span>${w('open')}</span><input id="wz-openFile" type="file" accept=".json,application/json" class="vh"></label>
          <button class="btn" type="button" data-act="close">${w('close')}</button>
        </div>
      </header>
      <div class="wz-layout">
        <nav class="panel" aria-label="${esc(w('s.export'))}"><ol id="wz-steps"></ol></nav>
        <main class="panel" id="wz-form" aria-live="polite"></main>
        <aside class="panel" id="wz-preview"></aside>
      </div>`;
    this.renderSteps(res);
    this.renderForm(res);
    this.renderPreview();
  }

  stateOf(r, i) {
    if (r.err.length) return 'err';
    if (r.warn.length) return 'warn';
    return i === TRACE && !this.D.axisSrc ? 'opt' : 'ok';
  }

  renderSteps(res) {
    const D = this.D;
    this.$('steps').innerHTML = STEPS.map((s, i) => {
      const st = i === LAST ? (res.some((r) => r.err.length) ? 'err' : 'ok') : this.stateOf(res[i], i);
      const label = i === LAST ? (st === 'ok' ? w('st.ready') : '') : w('st.' + st);
      return `<li><button type="button" data-go="${i}"${D.step === i ? ' aria-current="step"' : ''}><span class="wz-n">${i + 1}</span><span>${w('s.' + s)}</span><span class="wz-st ${st}">${label}</span></button></li>`;
    }).join('');
  }

  renderForm(res) {
    const D = this.D;
    const r = res[D.step];
    const msgs = this.msgHTML(r);
    this.$('form').innerHTML = this.form(STEPS[D.step], res) + (D.step < LAST ? `<div id="wz-msgs">${msgs}</div>` : msgs)
      + `<div class="wz-nav"><button class="btn" type="button" data-go="${D.step - 1}"${D.step === 0 ? ' disabled' : ''}>${w('prev')}</button>
      ${D.step < LAST ? `<button class="btn primary" type="button" data-go="${D.step + 1}">${w('next')}</button>` : ''}</div>`;
  }

  // Mise a jour legere pendant la saisie : le champ garde le focus.
  soft() {
    const D = this.D;
    const res = check(D, this.others());
    this.renderSteps(res);
    this.renderPreview();
    const r = res[D.step];
    const box = this.$('msgs');
    if (box) box.innerHTML = this.msgHTML(r);
    if (STEPS[D.step] === 'projet' && this.$('id')) this.$('id').textContent = projectId(D) || '–';
    if (STEPS[D.step] === 'anneau') {
      const circ = num(D.circumference) || 0;
      const sum = D.segments.reduce((a, s) => a + (num(s.deg) || 0), 0);
      D.segments.forEach((s, i) => (this.$('arc-' + i).textContent = circ ? fmt(((num(s.deg) || 0) / 360) * circ, 3) : '–'));
      this.$('segSum').textContent = fmt(sum, 2);
      this.$('segSum').style.color = Math.abs(sum - 360) > 0.01 ? 'var(--crack)' : 'var(--lip)';
      this.$('arcSum').textContent = circ ? fmt((sum / 360) * circ, 3) : '–';
      this.$('diam').value = circ ? fmt(circ / Math.PI, 3) + ' ' + D.unit : '–';
    }
  }

  // Messages de l'etape ; nom deja pris par un projet du PC : on propose de l'ouvrir pour lui ajouter un tunnel.
  msgHTML(r) {
    const D = this.D;
    let h = r.err.length || r.warn.length
      ? `<ul class="wz-msgs">${r.err.map((m) => `<li class="err">${esc(m)}</li>`).join('')}${r.warn.map((m) => `<li class="warn">${esc(m)}</li>`).join('')}</ul>` : '';
    if (STEPS[D.step] === 'projet' && !D.id && this.others().includes(projectId(D)) && this.h.project?.(projectId(D))) {
      h += `<div class="switch"><button class="btn mini primary" type="button" data-act="openExisting">${w('b.openExisting')}</button></div>`;
    }
    return h;
  }

  field(label, key, val, o = {}) {
    return `<label class="f">${label}<input id="wz-${o.id || 'f-' + key.replace(/\./g, '-')}" data-k="${key}" value="${esc(val)}"${o.num ? ' class="num" inputmode="decimal"' : ''}${o.ro ? ' readonly' : ''}${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}>${o.hint ? `<span class="hint">${o.hint}</span>` : ''}</label>`;
  }

  form(id, res) {
    const D = this.D;
    const u = D.unit;
    if (id === 'projet') {
      return `<h2>${w('s.projet')}</h2><p class="wz-lead">${w('lead.projet')}</p>
        <div class="wz-grid2">${this.field(w('f.name'), 'name', D.name, { ph: 'PRT' })}
          <label class="f">${w('f.unit')}<select id="wz-f-unit" data-k="unit" data-re="1">
            <option value="ft"${u === 'ft' ? ' selected' : ''}>${w('u.ft')}</option><option value="m"${u === 'm' ? ' selected' : ''}>${w('u.m')}</option></select></label></div>
        <p class="small empty">${D.id ? esc(w('f.idKept', { id: D.id })) : w('f.id', { id: `<span class="mono" id="wz-id">${esc(projectId(D) || '–')}</span>` })}</p>`;
    }
    if (id === 'anneau') {
      const circ = num(D.circumference) || 0;
      const sum = D.segments.reduce((a, s) => a + (num(s.deg) || 0), 0);
      return `<h2>${w('s.anneau')}</h2><p class="wz-lead">${w('lead.anneau')}</p>
        <div class="wz-grid4">
          ${this.field(w('f.circ', { u }), 'circumference', D.circumference, { num: 1 })}
          ${this.field(w('f.keys'), 'keyPositions', D.keyPositions, { num: 1, hint: w('h.keys') })}
          <label class="f">${w('f.diam')}<input id="wz-diam" class="num" readonly value="${circ ? fmt(circ / Math.PI, 3) + ' ' + u : '–'}"></label>
        </div>
        <div class="wz-tw"><table>
          <thead><tr><th>${w('c.order')}</th><th>${w('c.seg')}</th><th class="r">${w('c.deg')}</th><th class="r">${w('c.arc', { u })}</th><th></th></tr></thead>
          <tbody>${D.segments.map((s, i) => `<tr>
            <td class="c mono">${i === 0 ? w('key') : i}</td>
            <td><input id="wz-seg-name-${i}" data-k="segments.${i}.name" value="${esc(s.name)}" aria-label="${w('c.seg')} ${i + 1}"></td>
            <td><input id="wz-seg-deg-${i}" class="num" data-k="segments.${i}.deg" value="${esc(s.deg)}" inputmode="decimal" aria-label="${w('c.deg')} ${i + 1}"></td>
            <td class="r" id="wz-arc-${i}">${circ ? fmt(((num(s.deg) || 0) / 360) * circ, 3) : '–'}</td>
            <td class="wz-acts">
              <button class="btn mini" type="button" data-act="segUp" data-i="${i}" aria-label="${w('up')}"${i === 0 ? ' disabled' : ''}>↑</button>
              <button class="btn mini" type="button" data-act="segDown" data-i="${i}" aria-label="${w('down')}"${i === D.segments.length - 1 ? ' disabled' : ''}>↓</button>
              <button class="btn mini danger" type="button" data-act="segDel" data-i="${i}" aria-label="${w('del')}">×</button></td></tr>`).join('')}
          </tbody>
          <tfoot><tr><td></td><td class="empty small">${w('total')}</td><td class="r wz-sum" id="wz-segSum" style="color:${Math.abs(sum - 360) > 0.01 ? 'var(--crack)' : 'var(--lip)'}">${fmt(sum, 2)}</td>
            <td class="r" id="wz-arcSum">${circ ? fmt((sum / 360) * circ, 3) : '–'}</td><td></td></tr></tfoot>
        </table></div>
        <div class="switch"><button class="btn mini" type="button" data-act="segAdd">${w('b.segAdd')}</button><button class="btn mini" type="button" data-act="segEven">${w('b.segEven')}</button></div>`;
    }
    if (id === 'types') {
      return `<h2>${w('s.types')}</h2><p class="wz-lead">${w('lead.types')}</p>
        <div class="wz-tw"><table>
          <thead><tr><th>${w('c.code')}</th><th>${w('c.mat')}</th><th class="r">${w('c.width', { u })}</th><th class="r">${w('c.taper', { u: smallUnit(u) })}</th><th class="r">${w('c.rings')}</th><th></th></tr></thead>
          <tbody>${D.types.map((t, i) => {
            const used = D.tunnels.reduce((a, tu) => a + runs(tu).filter((r) => r.code === t.code).reduce((s, r) => s + r.to - r.from + 1, 0), 0);
            return `<tr>
              <td><input id="wz-type-code-${i}" data-k="types.${i}.code" data-re="change" value="${esc(t.code)}" aria-label="${w('c.code')}"></td>
              <td><select id="wz-type-mat-${i}" data-k="types.${i}.material" aria-label="${w('c.mat')}">${MATS.map((k) => `<option value="${k}"${t.material === k ? ' selected' : ''}>${tr('mat.' + k)}</option>`).join('')}</select></td>
              <td><input id="wz-type-w-${i}" class="num" data-k="types.${i}.width" value="${esc(t.width)}" inputmode="decimal" aria-label="${w('c.width', { u })}"></td>
              <td><input id="wz-type-taper-${i}" class="num" data-k="types.${i}.taper" value="${esc(t.taper ?? '')}" inputmode="decimal" placeholder="0" aria-label="${w('c.taper', { u: smallUnit(u) })}"></td>
              <td class="r">${used.toLocaleString()}</td>
              <td><button class="btn mini danger" type="button" data-act="typeDel" data-i="${i}" aria-label="${w('del')}"${used ? ` disabled title="${esc(w('usedInPlan'))}"` : ''}>×</button></td></tr>`;
          }).join('')}</tbody></table></div>
        <div class="switch"><button class="btn mini" type="button" data-act="typeAdd">${w('b.typeAdd')}</button></div>`;
    }
    if (id === 'tunnels') {
      const opts = (sel) => D.types.map((t) => `<option${t.code === sel ? ' selected' : ''}>${esc(t.code)}</option>`).join('')
        + (D.types.some((t) => t.code === sel) ? '' : `<option selected>${esc(sel)}</option>`);
      return `<h2>${w('s.tunnels')}</h2><p class="wz-lead">${w('lead.tunnels')}</p>
        ${D.tunnels.map((t, ti) => `
        <section class="wz-card">
          <div class="wz-card-head"><h3>${esc(t.name || w('tun.n', { n: ti + 1 }))}</h3>
            <span class="switch"><button class="btn mini" type="button" data-act="tunDup" data-i="${ti}">${w('tun.dup')}</button>
            <button class="btn mini danger" type="button" data-act="tunDel" data-i="${ti}"${D.tunnels.length < 2 ? ' disabled' : ''}>${w('tun.del')}</button></span></div>
          <div class="wz-grid4">
            ${this.field(w('f.tunId'), `tunnels.${ti}.id`, t.id, { hint: w(t.kept ? 'h.tunIdKept' : 'h.tunId'), ro: t.kept })}
            ${this.field(w('f.tunName'), `tunnels.${ti}.name`, t.name)}
            ${this.field(w('f.tbm'), `tunnels.${ti}.tbm`, t.tbm ?? '', { hint: w('h.tbm') })}
            ${this.field(w('f.total'), `tunnels.${ti}.total`, t.total, { num: 1 })}
            ${this.field(w('f.client1', { u: D.unit }), `tunnels.${ti}.clientStart`, t.clientStart ?? '', { hint: t.offsetM && !t.clientStart ? esc(w('h.oldOffset', { v: t.offsetM })) : w('h.client1') })}
            <label class="f">${w('f.clientDir')}<select id="wz-f-tunnels-${ti}-clientDir" data-k="tunnels.${ti}.clientDir" data-int="1"><option value="1"${t.clientDir < 0 ? '' : ' selected'}>${w('dir.up')}</option><option value="-1"${t.clientDir < 0 ? ' selected' : ''}>${w('dir.down')}</option></select><span class="hint">${w('h.clientDir')}</span></label>
          </div>
          <div class="wz-tw"><table>
            <thead><tr><th class="r">${w('c.from')}</th><th>${w('c.type')}</th><th class="r">${w('c.to')}</th><th class="r">${w('c.nb')}</th><th></th></tr></thead>
            <tbody>${t.plan.map(([a, l], pi) => {
              const run = runs(t).find((r) => r.from === num(a) && r.code === l);
              return `<tr><td><input id="wz-plan-${ti}-${pi}-a" class="num" data-k="tunnels.${ti}.plan.${pi}.0" value="${esc(a)}" inputmode="numeric" aria-label="${w('c.from')}"></td>
                <td><select id="wz-plan-${ti}-${pi}-t" data-k="tunnels.${ti}.plan.${pi}.1" aria-label="${w('c.type')}">${opts(l)}</select></td>
                <td class="r">${run ? run.to : '–'}</td><td class="r">${run ? run.to - run.from + 1 : '–'}</td>
                <td><button class="btn mini danger" type="button" data-act="planDel" data-t="${ti}" data-i="${pi}" aria-label="${w('del')}"${t.plan.length < 2 ? ' disabled' : ''}>×</button></td></tr>`;
            }).join('')}</tbody></table></div>
          <div class="switch"><button class="btn mini" type="button" data-act="planAdd" data-t="${ti}">${w('b.planAdd')}</button>
            <button class="btn mini" type="button" data-act="planSort" data-t="${ti}">${w('b.planSort')}</button></div>
          <details><summary>${w('paste.sum')}</summary>
            <div class="wz-paste"><p class="small empty">${w('paste.help')}</p>
              <textarea id="wz-paste-${ti}" rows="5" placeholder="1&#9;A1&#10;42&#9;B1&#10;44&#9;A1"></textarea>
              <div class="switch"><button class="btn mini" type="button" data-act="planPaste" data-t="${ti}">${w('b.paste')}</button></div></div>
          </details>
        </section>`).join('')}
        <div class="switch"><button class="btn mini" type="button" data-act="tunAdd">${w('b.tunAdd')}</button></div>`;
    }
    if (id === 'rfr') {
      const info = rfrInfo(D);
      const cols = Object.values(D.rfr);
      const sel = (k) => (info
        ? `<label class="f">${w('r.' + k)}<select id="wz-rfr-${k}" data-k="rfr.${k}" data-re="1">${(info.head.includes(D.rfr[k]) ? [] : [`<option selected>${esc(D.rfr[k])}</option>`])
          .concat(info.head.filter(Boolean).map((h) => `<option${h === D.rfr[k] ? ' selected' : ''}>${esc(h)}</option>`)).join('')}</select></label>`
        : this.field(w('r.' + k), `rfr.${k}`, D.rfr[k]));
      return `<h2>${w('s.rfr')}</h2><p class="wz-lead">${w('lead.rfr')}</p>
        <div class="switch"><label class="btn"><span>${w('b.rfr')}</span><input id="wz-rfrFile" type="file" accept=".csv,text/csv" class="vh"></label>
          ${info ? `<span class="small empty">${esc(w('rfr.info', { f: D.rfrSample.name, c: info.head.length, n: info.count }))}</span>` : ''}</div>
        <div class="wz-grid4">${sel('ring')}${sel('pm')}${sel('keyProposed')}${sel('key')}</div>
        ${info ? `<div class="wz-tw"><table>
          <thead><tr>${info.head.map((h) => `<th class="${cols.includes(h) ? 'hl' : ''}">${esc(h) || `<span class="empty">${w('rfr.empty')}</span>`}</th>`).join('')}</tr></thead>
          <tbody>${info.rows.slice(0, 6).map((r) => `<tr>${info.head.map((h, i) => `<td class="mono small ${cols.includes(h) ? 'hl' : ''}">${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
        ${info.offset != null && info.firstPm != null ? `<div class="wz-card"><p>${esc(w('rfr.offset', { n: info.firstRing ?? 1, v: `${fmt(rfrClient(D, info), 2)} ${D.unit}` }))}</p>
          <div class="switch">${(info.firstRing === 1 ? D.tunnels : []).map((t, ti) => `<button class="btn mini" type="button" data-act="useOffset" data-t="${ti}">${esc(w('b.useOffset', { t: t.name || t.id }))}</button>`).join('')}</div></div>` : ''}` : ''}`;
    }
    if (id === 'trace') {
      const s = D.axisSrc;
      const ncols = s ? Math.max(...s.rows.slice(0, 50).map((r) => r.length)) : 0;
      const colSel = (i, label) => `<label class="f">${label}<select id="wz-axis-col-${i}" data-axcol="${i}">${Array.from({ length: ncols }, (_, c) => `<option value="${c}"${s.cols[i] === c ? ' selected' : ''}>${w('col', { n: c + 1 })}</option>`).join('')}</select></label>`;
      return `<h2>${w('s.trace')} <span class="small empty">${w('optional')}</span></h2><p class="wz-lead">${w('lead.trace')}</p>
        <div class="switch"><label class="btn"><span>${w('b.axis')}</span><input id="wz-axisFile" type="file" accept=".txt,.csv,.xyz,.dat,text/plain" class="vh"></label>
          ${s ? `<span class="small empty">${esc(w('axis.info', { f: s.name, n: axisPoints(D).length }))}</span><button class="btn mini danger" type="button" data-act="axisDel">${w('b.axisDel')}</button>` : ''}</div>
        ${s ? `
        <div class="wz-tw"><table><thead><tr>${Array.from({ length: ncols }, (_, c) => `<th class="r ${s.cols.includes(c) ? 'hl' : ''}">${c + 1}${c === s.cols[0] ? ' · E' : c === s.cols[1] ? ' · N' : c === s.cols[2] ? ' · Z' : ''}</th>`).join('')}</tr></thead>
          <tbody>${s.rows.slice(0, 4).map((r) => `<tr>${Array.from({ length: ncols }, (_, c) => `<td class="r small ${s.cols.includes(c) ? 'hl' : ''}">${r[c] ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="wz-grid4">${colSel(0, w('f.e'))}${colSel(1, w('f.n'))}${colSel(2, w('f.z'))}
          ${this.field(w('f.height'), 'axisSrc.height', s.height, { num: 1, hint: w('h.height') })}</div>
        <div class="wz-grid2">
          <label class="f">${w('f.axisUnit')}<select id="wz-axis-unit" data-k="axisSrc.unit" data-re="1"><option value="ft"${s.unit === 'ft' ? ' selected' : ''}>${w('u.ftS')}</option><option value="m"${s.unit === 'm' ? ' selected' : ''}>${w('u.mS')}</option></select></label>
          <label class="f">${w('f.rfrUnit')}<select id="wz-axis-rfrunit" data-k="axisSrc.rfrUnit" data-re="1"><option value="m"${s.rfrUnit === 'm' ? ' selected' : ''}>${w('u.mS')}</option><option value="ft"${s.rfrUnit === 'ft' ? ' selected' : ''}>${w('u.ftS')}</option></select>
            <span class="hint">${w('h.scale', { k: `<span class="mono">${coordScale(D).toFixed(6)}</span>` })}</span></label>
        </div>
        <h3>${w('axis.pos')}</h3>
        <div class="wz-tw"><table><thead><tr><th>${w('c.tunnel')}</th><th class="r">${w('c.start', { u: s.unit })}</th><th>${w('c.dir')}</th></tr></thead>
          <tbody>${D.tunnels.map((t, ti) => `<tr><td>${esc(t.name || t.id)}</td>
            <td><input id="wz-ax-start-${ti}" class="num" data-k="tunnels.${ti}.axisStart" value="${esc(t.axisStart ?? '')}" inputmode="decimal" aria-label="${w('c.start', { u: s.unit })}"></td>
            <td><select id="wz-ax-dir-${ti}" data-k="tunnels.${ti}.axisDir" data-int="1" aria-label="${w('c.dir')}"><option value="1"${t.axisDir >= 0 ? ' selected' : ''}>${w('dir.with')}</option><option value="-1"${t.axisDir < 0 ? ' selected' : ''}>${w('dir.against')}</option></select></td></tr>`).join('')}
          </tbody></table></div>` : ''}`;
    }
    const errs = res.reduce((a, r) => a + r.err.length, 0);
    return `<h2>${w('s.export')}</h2><p class="wz-lead">${w('lead.export')}</p>
      <div class="wz-tw"><table><thead><tr><th>${w('c.step')}</th><th>${w('c.state')}</th><th>${w('c.notes')}</th></tr></thead><tbody>
        ${STEPS.slice(0, LAST).map((st, i) => {
          const s = this.stateOf(res[i], i);
          return `<tr><td><button class="btn mini" type="button" data-go="${i}">${i + 1}. ${w('s.' + st)}</button></td>
            <td class="wz-st ${s}">${w('st.' + s)}</td><td class="small">${[...res[i].err, ...res[i].warn].map(esc).join('<br>') || '<span class="empty">—</span>'}</td></tr>`;
        }).join('')}
      </tbody></table></div>
      <div class="switch wz-save">
        <button class="btn primary" type="button" id="wz-saveApp" data-act="saveApp"${errs ? ' disabled' : ''}>${w('b.saveApp')}</button>
        <button class="btn" type="button" id="wz-saveFile" data-act="saveFile"${errs ? ' disabled' : ''}>${w('b.saveFile')}</button>
        ${D.id && this.h.ids().includes(D.id) ? `<button class="btn danger" type="button" data-act="remove">${w('b.delete')}</button>` : ''}
      </div>
      <p class="small empty">${errs ? esc(w('exp.errs', { n: errs })) : w('exp.file', { f: `<span class="mono">${esc(fileName(D.name))}</span>` })}</p>`;
  }

  renderPreview() {
    const D = this.D;
    const id = STEPS[D.step];
    let h = '';
    if (id === 'projet' || id === 'anneau') {
      const kp = Math.max(1, Math.min(48, num(D.keyPositions) || 12));
      h += `<h3>${w('pv.ring')}</h3><div id="wz-ringBox">${ringSVG(D)}</div>
        <label class="f">${w('pv.key')}<input id="wz-pvKey" type="range" min="1" max="${kp}" value="${Math.min(D.previewKey, kp)}"></label>
        <p class="wz-legend"><span><i style="background:var(--accent)"></i>${w('lg.key')}</span><span><i style="background:var(--seg-b)"></i>${w('lg.near')}</span><span><i style="background:var(--seg)"></i>${w('lg.other')}</span></p>
        <dl class="kv"><dt>${w('pv.taper')}</dt><dd>${D.types.some((t) => num(t.taper)) ? esc(w('pv.taperV', { v: D.types.map((t) => `${t.code} ${fmt(num(t.taper) || 0, 3)} ${smallUnit(D.unit)}`).join(' · ') })) : w('pv.none')}</dd>
        <dt>${w('pv.dev')}</dt><dd>${num(D.circumference) ? `${fmt(num(D.circumference), 3)} ${D.unit}` : '–'}</dd></dl>`;
    } else if (id === 'types' || id === 'tunnels') {
      h += `<h3>${w('pv.plan')}</h3>`;
      for (const t of D.tunnels) {
        const len = tunnelLength(D, t);
        h += `<div><p class="small"><b>${esc(t.name || t.id)}</b> <span class="empty">· ${esc(w('pv.rings', { n: num(t.total) || 0 }))} · ${fmt(len, 1)} ${D.unit}${D.unit === 'ft' ? ` (${fmt(len / FT_PER_M, 1)} m)` : ''}</span></p>${stripSVG(D, t)}</div>`;
      }
      h += `<p class="wz-legend">${D.types.map((t) => `<span><i style="background:${MAT_COLOR[t.material]}"></i>${esc(t.code)} · ${tr('mat.' + t.material)} ${esc(t.width)} ${D.unit}</span>`).join('')}</p>`;
    } else if (id === 'rfr') {
      const info = rfrInfo(D);
      h += `<h3>${w('pv.rfr')}</h3>`;
      if (!info) h += `<p class="small empty">${w('pv.rfrNone')}</p>`;
      else {
        const pitchU = info.pitch == null ? null : D.unit === 'ft' ? info.pitch * FT_PER_M : info.pitch;
        const near = pitchU == null ? null : D.types.reduce((b, t) => (!b || Math.abs(num(t.width) - pitchU) < Math.abs(num(b.width) - pitchU) ? t : b), null);
        const ok = near && Math.abs(num(near.width) - pitchU) < 0.05;
        h += `<dl class="kv"><dt>${w('pv.read')}</dt><dd>${info.count}</dd>
          <dt>${w('pv.pitch')}</dt><dd>${info.pitch == null ? '–' : `${fmt(info.pitch, 4)} m = ${fmt(pitchU, 3)} ${D.unit}`}</dd>
          <dt>${w('pv.match')}</dt><dd style="color:${ok ? 'var(--lip)' : 'var(--other)'}">${near ? `${esc(near.code)} (${esc(near.width)} ${D.unit})${ok ? ' ✓' : esc(w('pv.gap'))}` : '–'}</dd>
          <dt>${w('pv.offset')}</dt><dd>${info.offset == null ? w('pv.notFound') : fmt(info.offset, 3) + ' m'}</dd></dl>
          <p class="small empty">${w('pv.pitchNote')}</p>`;
      }
    } else if (id === 'trace') {
      h += `<h3>${w('pv.axis')}</h3>${D.axisSrc ? axisSVG(D) : `<p class="small empty">${w('pv.noAxis')}</p>`}`;
      if (D.axisSrc) {
        const L = axisLength(D);
        const k = D.axisSrc.unit === 'm' ? (D.unit === 'm' ? 1 : 1 / FT_PER_M) : D.unit === 'm' ? FT_PER_M : 1;
        h += `<dl class="kv"><dt>${w('pv.pts')}</dt><dd>${axisPoints(D).length}</dd><dt>${w('pv.axisLen')}</dt><dd>${fmt(L, 1)} ${D.axisSrc.unit}</dd>
          ${D.tunnels.map((t) => {
            const len = tunnelLength(D, t) * k;
            return `<dt>${esc(t.name || t.id)}</dt><dd>${fmt(len, 1)} ${D.axisSrc.unit}${len > L ? esc(w('pv.longer')) : ''}</dd>`;
          }).join('')}</dl>`;
      }
    } else {
      const p = buildProject(D);
      const shown = p.axis ? { ...p, axis: { ...p.axis, points: `[ … ${p.axis.points.length} points … ]` } } : p;
      const text = JSON.stringify(shown, (k, v) => (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'string' ? `§${v[0]}:${v[1]}` : v), 2)
        .replace(/"§(-?[\d.]+):([^"]*)"/g, '[$1, "$2"]');
      h += `<h3>${w('pv.file')}</h3><pre class="wz-json">${esc(text)}</pre><p class="small empty">${(JSON.stringify(p).length / 1024).toFixed(1)} Ko</p>`;
    }
    this.$('preview').innerHTML = h;
  }

  set(path, value) {
    const keys = path.split('.');
    let o = this.D;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys.at(-1)] = value;
  }

  onInput(e) {
    const el = e.target;
    const D = this.D;
    if (el.id === 'wz-pvKey') {
      D.previewKey = Number(el.value);
      this.$('ringBox').innerHTML = ringSVG(D);
      return;
    }
    if (!el.dataset.k || el.tagName === 'SELECT' || el.readOnly) return;
    const k = el.dataset.k;
    const old = k.startsWith('types.') && k.endsWith('.code') ? D.types[+k.split('.')[1]].code : null;
    this.set(k, el.value);
    // Un type renomme reste utilise par les plans.
    if (old !== null) for (const t of D.tunnels) t.plan.forEach((p) => p[1] === old && (p[1] = el.value.trim()));
    this.touch();
    this.soft();
  }

  onChange(e) {
    const el = e.target;
    const D = this.D;
    if (el.dataset.axcol !== undefined) {
      D.axisSrc.cols[+el.dataset.axcol] = Number(el.value);
      this.touch();
      return this.render();
    }
    if (el.tagName === 'SELECT' && el.dataset.k) {
      this.set(el.dataset.k, el.dataset.int ? Number(el.value) : el.value);
      this.touch();
      return el.dataset.re ? this.render() : this.soft();
    }
    if (el.dataset.re === 'change') return this.render();
    if (el.type === 'file') this.readFile(el);
  }

  onClick(e) {
    const go = e.target.closest('[data-go]');
    if (go && !go.disabled) {
      this.D.step = Math.max(0, Math.min(LAST, Number(go.dataset.go)));
      this.render();
      this.root.scrollTo?.({ top: 0 });
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const keep = this.act(b.dataset.act, Number(b.dataset.i), Number(b.dataset.t));
    if (keep === false) return;
    this.touch();
    this.render();
  }

  act(name, i, t) {
    const D = this.D;
    const say = this.h.notify;
    switch (name) {
      case 'close': this.close(); return false;
      case 'segAdd': D.segments.push({ name: 'S' + D.segments.length, deg: '0' }); break;
      case 'segDel': D.segments.splice(i, 1); break;
      case 'segUp': D.segments.splice(i - 1, 2, D.segments[i], D.segments[i - 1]); break;
      case 'segDown': D.segments.splice(i, 2, D.segments[i + 1], D.segments[i]); break;
      case 'segEven': {
        const d = String(+(360 / D.segments.length).toFixed(6));
        D.segments.forEach((s) => (s.deg = d));
        break;
      }
      case 'typeAdd': D.types.push({ code: 'T' + (D.types.length + 1), material: 'concrete', width: '', taper: D.types[0]?.taper ?? '0' }); break;
      case 'typeDel': D.types.splice(i, 1); break;
      case 'tunAdd': D.tunnels.push({ id: 'T' + (D.tunnels.length + 1), name: 'Tunnel ' + (D.tunnels.length + 1), tbm: '', total: '', offsetM: '', clientStart: '', clientDir: 1, axisStart: '', axisDir: 1, plan: [['1', D.types[0]?.code || '']] }); break;
      case 'openExisting': {
        const p = this.h.project?.(projectId(D));
        if (!p) return false;
        this.D = { ...draftOf(p), step: STEPS.indexOf('tunnels') };
        say(w('openedExisting', { p: p.name }));
        break;
      }
      case 'tunDup': {
        const src = D.tunnels[i];
        const ids = new Set(D.tunnels.map((x) => x.id));
        let n = D.tunnels.length + 1;
        while (ids.has('T' + n)) n++;
        D.tunnels.splice(i + 1, 0, { ...structuredClone(src), id: 'T' + n, name: `${src.name} (${w('copy')})`, offsetM: '', clientStart: '', axisStart: '', kept: false });
        break;
      }
      case 'tunDel':
        if (D.tunnels[i].kept && !confirm(w('confirm.tunDel'))) return false;
        D.tunnels.splice(i, 1);
        break;
      case 'planAdd': {
        const p = D.tunnels[t].plan;
        p.push([String((num(p.at(-1)?.[0]) || 0) + 1), D.types[0]?.code || '']);
        break;
      }
      case 'planDel': D.tunnels[t].plan.splice(i, 1); break;
      case 'planSort': D.tunnels[t].plan.sort((a, b) => (num(a[0]) || 0) - (num(b[0]) || 0)); break;
      case 'planPaste': {
        const lines = this.$('paste-' + t).value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const plan = lines.map((l) => l.split(/[\t;,\s]+/)).filter((c) => c.length >= 2 && /^\d+$/.test(c[0])).map((c) => [c[0], c[1]]);
        if (!plan.length) {
          say(w('paste.none'));
          return false;
        }
        D.tunnels[t].plan = plan.sort((a, b) => a[0] - b[0]);
        say(w('paste.ok', { n: plan.length }));
        break;
      }
      case 'useOffset':
        D.tunnels[t].clientStart = String(+rfrClient(D, rfrInfo(D)).toFixed(3));
        say(w('rfr.applied', { t: D.tunnels[t].name }));
        break;
      case 'axisDel': D.axisSrc = null; break;
      case 'saveFile': {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(stamped(D), null, 2)], { type: 'application/json' }));
        a.download = fileName(D.name);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        return false;
      }
      case 'saveApp':
        this.h.save(stamped(D)).then(() => this.close(true));
        return false;
      case 'remove':
        this.h.remove(D.id).then((gone) => gone && this.close(true));
        return false;
      default: return false;
    }
    return true;
  }

  readFile(input) {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    const D = this.D;
    const say = this.h.notify;
    f.text().then((text) => {
      if (input.id === 'wz-rfrFile') {
        const head = rfrHead(text);
        if (!head.length) return say(w('rfr.void'));
        D.rfrSample = { name: f.name, text: rfrLines(text).slice(0, 4000).join('\n') };
        if (Object.values(D.rfr).some((c) => !head.includes(c))) say(w('rfr.pick'));
      } else if (input.id === 'wz-axisFile') {
        const rows = text.split(/\r?\n/).map((l) => {
          let c = l.trim().split(/[;\t ]+/);
          if (c.length === 1) c = c[0].split(',');
          return c.map((x) => Number(x.replace(',', '.')));
        }).filter((r) => r.filter(Number.isFinite).length >= 3);
        if (rows.length < 2) return say(w('axis.bad'));
        const n = rows[0].length;
        D.axisSrc = { name: f.name, rows, cols: n >= 4 ? [n - 3, n - 2, n - 1] : [0, 1, 2], unit: D.unit, rfrUnit: 'm', height: '0' };
        say(w('axis.read', { n: rows.length }));
      } else if (input.id === 'wz-openFile') {
        try {
          const p = JSON.parse(text);
          if (p.format !== FORMAT) throw new Error();
          // L'identifiant du fichier est garde : d'autres appareils ont peut-etre deja des donnees sous ce projet.
          this.D = { ...draftOf(p, f.name), step: D.step };
          say(w('open.ok', { p: this.D.name }));
        } catch {
          return say(w('open.bad'));
        }
      }
      this.touch();
      this.render();
    });
  }
}
