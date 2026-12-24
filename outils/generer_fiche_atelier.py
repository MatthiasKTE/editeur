#!/usr/bin/env python3
"""KTE – Fiches atelier (Fraisage, Tournage, Fraisage Fil) et fiche d'achats des éléments standards.

Usage :
    python3 generer_fiche_atelier.py FA_<affaire>.json logo_kte.png <dossier de sortie>

Le JSON décrit l'affaire et une ou plusieurs fiches :
{
  "affaire": "D26xxxx", "client": "Client (site)", "edition": "15/10/2026",
  "delai_atelier": "10/11/2026", "expedition": "13/11/2026", "referent": "Prénom Nom",
  "dossier_nom": "D26xxxx <libellé>", "dossier_url": "https://<sharepoint>/…",
  "vignettes": "chemin/du/dossier/Vignettes",          # PNG carrés, nom libre (champ "vignette" des lignes)
  "fiches": [
    {"metier": "Fraisage",                              # Fraisage | Tournage | Fraisage Fil | Contrôle
     "lignes": [{"vignette": "D26xxxx_Rep01_Plaque_base.png", "rep": "1", "designation": "Plaque base",
                 "ref": "Réf. <n° de plan>", "qte": 1, "matiere": "C45E", "traitement": "—",
                 "dimensions": "395 × 370 × 20"}],
     "plans_verso": ["../Contrôle/PC_D26xxxx_<réf>.pdf"],   # option (à proposer, validée par qui enregistre la commande)
     "gravure": {"oui": true, "texte": "N° de rep. + D26xxxx", "procede": "Laser"},   # ou {"oui": false}
     "autres_pieces": {"aucune": false, "kte": true, "sst": true},   # absent = cases vides (à cocher à la main)
     "procedure_bride": {"bruts": "disques Ø125 × 20 P265GH"},   # option : page « Procédure Bride » par référence
     "observations": ["…"]},
    {"metier": "Achats",                                # fiche d'achats des éléments standards
     "reception": "03/11/2026", "referent_achat": "Prénom Nom",
     "lignes": [{"rep": "9", "designation": "Colonne", "ref": "601-14-80", "fournisseur": "<fournisseur>",
                 "dimensions": "Ø14 × 80", "qte": 2, "pour": "Montage"}],
     "observations": ["…"]}
  ]
}
Sortie : FA_<affaire>_<Métier>.pdf (FA_<affaire>_Achats_standards.pdf pour les achats).

Règles de présentation (validées le 15/10/2026) :
- n° d'affaire seul (sans le mot « Affaire »), gras 22 pt, sous le titre ;
- une couleur par métier, uniquement sur le titre et l'en-tête du tableau (pas d'aplat ni de bande : économie d'encre) ;
- vignette 24 mm par repère (colonne Visuel) pour les fiches de fabrication ;
- ligne Gravure (21/10/2026) sur toutes les fiches de fabrication : Non / Oui, et si Oui le texte à graver et le
  procédé (Machine / Laser) ; champ "gravure" absent = cases vides à cocher à la main ;
- document interne sans prix ;
- fiche sur plusieurs pages (22/10/2026) : flèche « Suite au verso » en bas de chaque page sauf la dernière.
Mise en page du 28/10/2026 :
- plus de ligne d'en-tête « KTE – Fiche de suivi… / Page n » ; « Page x/N » en bas au centre de chaque page ;
- titre = le métier seul (Fraisage, Tournage, Fraisage Fil, Contrôle, Éléments standards), en couleur ;
- client en gras 15 pt, sans la ville / le site entre parenthèses ; plus de ligne « Fiche FA-… – éditée le … » ;
- Expédition client en 15 pt gras noir ; plus de ligne « Dossier / plans » ;
- cadre « Observations » toujours présent, vide pour une remarque manuelle ; une observation
  du JSON (rare) y est écrite en 13 pt ;
- ligne « Autres pièces de la commande : ☐ Aucune ☐ KTE ☐ Sous-traitance » (25/11/2026) sous l'encadré des délais,
  sur toutes les fiches de fabrication (KTE et Sous-traitance peuvent être cochées ensemble) ;
- encadré des délais sur 2 lignes de même hauteur (27/11/2026) : Délai atelier / Expédition client, avec à droite
  « Référent » puis ses initiales (MK, SD, WB) ; plus de ligne « Référent affaire » ;
- option plans de contrôle au verso (27/11/2026) : "plans_verso" (PDF bullés, relatifs au JSON) → mention en gras
  « Plan de contrôle au verso → » sous le cadre Observations, alignée à droite, et plans ramenés en A4 au verso ;
  à proposer à chaque fiche, ajoutée seulement si la personne qui enregistre la commande l'accepte ;
- fiches de fabrication (sauf Contrôle) : en bas de la page 1, tableaux Appro matière (2 lignes) et Appro outillage
  (1 ligne), colonnes Fournisseur / ARC (croix à réception de l'ARC) / Date de livraison, remplis à la main par l'opérateur.
Procédure Bride (07/12/2026, modèle D265191) : "procedure_bride" sur une fiche de fabrication (true, ou
  {"bruts": "<format et matière des bruts>"} ; "bruts" peut aussi être donné ligne par ligne, "procedure": false exclut
  une ligne) → une page « Procédure Bride » par référence après la fiche, comptée dans « Page x/N » : réception des
  bruts, contrôle dimensionnel 10 % (min. 5, dont la 1re et la dernière, 100 % des cotes, RC_<affaire>.xlsx),
  contrôle visuel 100 %, comptage / huilage / emballage (bruts reçus = bonnes + HS + bruts rendus), retour au référent
  pour le BL, cadre Observations.
"""
import glob, json, math, os, re, sys
from typo_kte import rl, brut  # règles de lisibilité communes (insécables, ==surlignage==)
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.fonts import addMapping
from reportlab.platypus import PageBreak, KeepTogether, BaseDocTemplate, PageTemplate, Frame, Table, TableStyle, Paragraph, Spacer, Image, Flowable
from reportlab.lib.styles import ParagraphStyle

COUL = {'Fraisage': '#1F5FA8',       # bleu
        'Tournage': '#2E7D32',       # vert
        'Fraisage Fil': '#D96C00',   # orange
        'Contrôle': '#00838F',       # bleu canard
        'Achats': '#6A3D9A'}         # violet
GRIS = colors.HexColor('#6B6B6B'); TRAIT = colors.HexColor('#D0D0D0'); FOND = colors.HexColor('#F0F3F8')


def _polices():
    def f(nom):
        l = [p for p in glob.glob('/usr/share/fonts/**/*.ttf', recursive=True) + glob.glob('/Library/Fonts/*.ttf')
             + glob.glob(os.path.expanduser('~/Library/Fonts/*.ttf')) if p.endswith(nom)]
        return l[0] if l else None
    r, b = f('Carlito-Regular.ttf'), f('Carlito-Bold.ttf')
    if r and b:
        pdfmetrics.registerFont(TTFont('Carlito', r)); pdfmetrics.registerFont(TTFont('Carlito-Bold', b))
        for i, it in ((0, 0), (1, 0), (0, 1), (1, 1)):
            addMapping('Carlito', i, it, 'Carlito-Bold' if i else 'Carlito')
        return 'Carlito', 'Carlito-Bold'
    return 'Helvetica', 'Helvetica-Bold'


FR, FB = _polices()


def st(**k):
    b = dict(fontName=FR, fontSize=10, leading=12.5); b.update(k); return ParagraphStyle('s', **b)


N = st(); B = st(fontName=FB); P = st(fontSize=8.5, leading=10.5)


def _pied(aff, total=None, appro=False, K=None, nfiche=None):
    """Pied de page (28/10/2026) : plus de ligne d'en-tête ; « Page x/N » en bas au centre, flèche « Suite au verso »
    en bas à droite sauf sur la dernière page, et tableaux Appro matière / Appro outillage en bas de la page 1."""
    def f(c, doc):
        c.saveState(); c.setFont(FR, 9); c.setFillColor(GRIS)
        c.drawCentredString(105*mm, 7*mm, f'Page {doc.page}' + (f'/{total}' if total else ''))
        c.restoreState()
        if total and doc.page < (nfiche or total):
            _verso(c)
        if appro and doc.page == 1:
            t1, t2 = _appro(K)
            w2, h2 = t2.wrapOn(c, 182*mm, 60*mm); w1, h1 = t1.wrapOn(c, 182*mm, 60*mm)
            t2.drawOn(c, 14*mm, 14*mm); t1.drawOn(c, 14*mm, 14*mm + h2 + 3*mm)
    return f


BAS_APPRO = 50*mm   # place réservée en bas de la page 1 pour les tableaux d'appro


def _appro(K):
    """Appro matière (2 lignes) et Appro outillage (1 ligne) : fournisseur, ARC (case étroite cochée à réception de l'ARC
    de la commande fournisseur, 05/11/2026) et date de livraison, remplis à la main."""
    L = st(fontName=FB, fontSize=12, leading=14, textColor=K); H = st(fontName=FB, fontSize=9.5, leading=11, alignment=1)
    def tab(titre, n):
        rows = [[Paragraph(titre, L), Paragraph('Fournisseur', H), Paragraph('ARC', H),
                 Paragraph('Date de livraison', H)]] + [['', '', '', '']] * n
        t = Table(rows, colWidths=[36*mm, 84*mm, 12*mm, 50*mm], rowHeights=[7*mm] + [10*mm] * n)
        t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), .6, colors.HexColor('#9A9A9A')),
                               ('SPAN', (0, 0), (0, n)), ('BACKGROUND', (1, 0), (-1, 0), FOND),
                               ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
        return t
    return tab('Appro matière', 2), tab('Appro outillage', 1)


def _verso(c):
    """Flèche en bas de page : la fiche continue au verso (règle du 22/10/2026)."""
    c.saveState()
    x, y = 194*mm, 6*mm
    c.setFillColor(colors.black); c.setStrokeColor(colors.black)
    c.setFont(FB, 11); c.drawRightString(x - 14*mm, y + 1.5*mm, 'Suite au verso')
    c.setLineWidth(2.2); c.line(x - 12*mm, y + 3*mm, x - 3*mm, y + 3*mm)
    pth = c.beginPath(); pth.moveTo(x, y + 3*mm); pth.lineTo(x - 4.5*mm, y + 6*mm); pth.lineTo(x - 4.5*mm, y); pth.close()
    c.drawPath(pth, fill=1, stroke=0)
    c.restoreState()


def _doc(o, titre, appro):
    W, H = A4; haut, bas = 12*mm, 14*mm
    d = BaseDocTemplate(o, pagesize=A4, leftMargin=14*mm, rightMargin=14*mm, topMargin=haut, bottomMargin=bas,
                        title=titre, author='KTE')
    r1 = BAS_APPRO if appro else 0
    d.addPageTemplates([
        PageTemplate('p1', [Frame(14*mm, bas + r1, W - 28*mm, H - haut - bas - r1, id='f1')], autoNextPageTemplate='p2'),
        PageTemplate('p2', [Frame(14*mm, bas, W - 28*mm, H - haut - bas, id='f2')])])
    return d


def _construire(out, titre, story, aff, appro=False, K=None, versos=None, places=None):
    """Deux passes : nombre de pages, puis « Page x/N » et flèche « Suite au verso » sur toutes les pages sauf la dernière.
    versos = PDF des plans de contrôle bullés ajoutés au verso (option validée à l'enregistrement de la commande,
    27/11/2026) : pages ramenées au format A4 (paysage si le plan est en paysage), comptées dans « Page x/N »."""
    import io
    tmp = _doc(io.BytesIO(), titre, appro); e = _pied(aff, None, appro, K)
    for pt in tmp.pageTemplates: pt.onPage = e
    tmp.build(story()); n = tmp.page
    nv = 0
    if versos:
        import pymupdf
        for v in versos:
            with pymupdf.open(v) as d:
                nv += d.page_count
    doc = _doc(out, titre, appro); e = _pied(aff, n + nv, appro, K, nfiche=n)
    for pt in doc.pageTemplates: pt.onPage = e
    doc.build(story())
    if places:   # rempli pendant doc.build (Repere)
        # plans bullés intercalés (07/12/2026) : chaque plan remplace la page réservée au dos de sa Procédure Bride
        import pymupdf
        fa = pymupdf.open(out); W, H = A4
        for (v, i), pno in sorted(places.items(), key=lambda x: x[1]):
            with pymupdf.open(v) as src:
                pg = src[i]; pg.remove_rotation(); pay = pg.rect.width > pg.rect.height   # plan enregistré tourné (24/12/2026)
                w, h = (H, W) if pay else (W, H)
                fa.delete_page(pno - 1); np_ = fa.new_page(pno=pno - 1, width=w, height=h)
                np_.show_pdf_page(pymupdf.Rect(14, 14, w - 14, h - 9*mm), src, i)
                np_.insert_text((w/2 - 15, h - 5*mm), f'Page {pno}/{n + nv}', fontsize=9, color=(0.42, 0.42, 0.42))
        tmp_out = out + '.tmp'; fa.save(tmp_out); fa.close(); os.replace(tmp_out, out)
    if versos:
        import pymupdf
        fa = pymupdf.open(out); W, H = A4
        for v in versos:
            with pymupdf.open(v) as src:
                for i, pg in enumerate(src):
                    pg.remove_rotation()   # plan enregistré tourné : sinon coupé au verso (24/12/2026)
                    pay = pg.rect.width > pg.rect.height
                    w, h = (H, W) if pay else (W, H)
                    np_ = fa.new_page(width=w, height=h)
                    np_.show_pdf_page(pymupdf.Rect(14, 14, w - 14, h - 9*mm), src, i)
                    np_.insert_text((w/2 - 15, h - 5*mm), f'Page {n + i + 1}/{n + nv}', fontsize=9,
                                    color=(0.42, 0.42, 0.42))
        tmp_out = out + '.tmp'; fa.save(tmp_out); fa.close(); os.replace(tmp_out, out)
    return n + nv


def _client(c):
    """Nom du client sans la ville / le site entre parenthèses (28/10/2026)."""
    c = re.split(r'\s+[–—-]\s+', c or '')[0]          # « Client – commande 12345 … » → « Client »
    return re.sub(r'\s*\([^)]*\)', '', c).strip()


def _haut(a, logo, titre, K):
    """En-tête (28/10/2026) : logo | métier seul en couleur, n° d'affaire, client plus grand (sans ligne « Fiche FA-… »)."""
    T = st(fontName=FB, fontSize=24, leading=28, textColor=K, alignment=2)
    A = st(fontName=FB, fontSize=22, leading=26, alignment=2)
    C = st(fontName=FB, fontSize=15, leading=18, alignment=2)
    t = Table([[Image(logo, 24*mm, 24*mm),
                [Paragraph(titre, T), Paragraph(a['affaire'], A), Paragraph(rl(_client(a['client'])), C)]]],
              colWidths=[40*mm, 142*mm])
    t.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 0),
                           ('RIGHTPADDING', (0, 0), (-1, -1), 0)]))
    return t


INITIALES = {'matthias': 'MK', 'sébastien': 'SD', 'sebastien': 'SD', 'william': 'WB'}


def _initiales(nom):
    """Référent en initiales (27/11/2026) : Matthias Kielwasser → MK, Sébastien → SD, William → WB."""
    nom = (nom or '').strip()
    if not nom:
        return ''
    if nom.split()[0].lower() in INITIALES:
        return INITIALES[nom.split()[0].lower()]
    m = [w for w in re.split(r'[\s-]+', nom) if w]
    return ''.join(w[0].upper() for w in m[:2]) if len(m) > 1 else nom


def _info(lignes, ref=None):
    """Encadré des délais. ref = initiales du référent (27/11/2026) : colonne de droite « Référent » sur la ligne
    Délai atelier et initiales (MK, SD, WB) sur la ligne Expédition client, à la place de la ligne Référent affaire."""
    if ref is not None:
        R = st(fontName=FB, fontSize=15, leading=18, alignment=1)
        rows = [[Paragraph(k, B), v, ''] for k, v in lignes]
        rows[0][2] = Paragraph('Référent', st(fontName=FB, alignment=1))
        rows[1][2] = Paragraph(ref, R)
        t = Table(rows, colWidths=[40*mm, 117*mm, 25*mm], rowHeights=[9*mm] * len(rows))
        t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), .5, TRAIT), ('BACKGROUND', (0, 0), (0, -1), FOND),
                               ('BACKGROUND', (2, 0), (2, 0), FOND),
                               ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('TOPPADDING', (0, 0), (-1, -1), 4),
                               ('BOTTOMPADDING', (0, 0), (-1, -1), 4)]))
        return t
    t = Table([[Paragraph(k, B), v] for k, v in lignes], colWidths=[40*mm, 142*mm])
    t.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), .5, TRAIT), ('BACKGROUND', (0, 0), (0, -1), FOND),
                           ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('TOPPADDING', (0, 0), (-1, -1), 4),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 4)]))
    return t


class CadreObs(Flowable):
    """Cadre Observations vide : 24 mm de haut, réduit (14 mm mini) s'il reste moins de place en bas de page,
    pour ne pas faire passer la fiche sur deux pages à cause du seul cadre."""
    TITRE = "Observations"
    def __init__(self, hmax=24*mm, hmin=14*mm, reserve=0):
        super().__init__(); self.hmax, self.hmin, self.reserve = hmax, hmin, reserve; self.hAlign = "CENTER"
    def wrap(self, aW, aH):
        self.width = 182*mm; dispo = aH - 1 - self.reserve   # reserve : place gardée sous le cadre (mention verso)
        self.height = self.hmax if dispo >= self.hmax else (dispo if dispo >= self.hmin else self.hmax)
        return self.width, self.height
    def draw(self):
        c = self.canv; w, h, t = self.width, self.height, 6.5*mm
        c.saveState(); c.setFillColor(FOND); c.rect(0, h - t, w, t, stroke=0, fill=1)
        c.setStrokeColor(colors.HexColor('#9A9A9A')); c.setLineWidth(.6); c.rect(0, 0, w, h)
        c.setStrokeColor(TRAIT); c.setLineWidth(.5); c.line(0, h - t, w, h - t)
        c.setFillColor(colors.black); c.setFont(FB, 10); c.drawString(6, h - t + 2*mm, self.TITRE); c.restoreState()


RC_OBS = 'RC à compléter et sauvegarder dans Sharepoint'   # règle du 25/11/2026 : en rouge dès qu'un RC existe pour la commande


def rc_present(a, json_path=None):
    """Vrai si un RC est enregistré pour la commande : "rc": true dans le JSON (affaire ou fiche), ou fichier
    RC_<affaire>*.xlsx dans ../Contrôle (à côté du dossier Fiches atelier)."""
    if a.get('rc'):
        return True
    if json_path:
        d = os.path.join(os.path.dirname(os.path.abspath(json_path)), '..', 'Contrôle')
        return bool(glob.glob(os.path.join(d, f"RC_{a.get('affaire', '')}*.xlsx")))
    return False


def _observations(obs):
    """Cadre Observations toujours présent (28/10/2026) : réservé à une remarque manuelle du référent de l'affaire.
    Aucune observation automatique ; si le JSON en contient une, elle est écrite plus grand (13 pt)."""
    if not obs:
        return CadreObs()
    O = st(fontSize=13, leading=16.5)
    ORC = st(fontName=FB, fontSize=13, leading=16.5, textColor=colors.HexColor('#C00000'))
    t = Table([[Paragraph(CadreObs.TITRE, B)], [[Paragraph(rl(o), ORC if str(o).startswith('RC à compléter') else O) for o in obs]]],
              colWidths=[182*mm])
    t.setStyle(TableStyle([('BOX', (0, 0), (-1, -1), .6, colors.HexColor('#9A9A9A')),
                           ('LINEBELOW', (0, 0), (-1, 0), .5, TRAIT), ('BACKGROUND', (0, 0), (-1, 0), FOND),
                           ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 1), (-1, 1), 5),
                           ('BOTTOMPADDING', (0, 1), (-1, 1), 6)]))
    return KeepTogether([t])


class Case(Flowable):
    """Case à cocher 3,6 mm (croix si cochée)."""
    def __init__(self, coche): super().__init__(); self.coche = coche; self.width = self.height = 3.6*mm
    def draw(self):
        c = self.canv; c.setLineWidth(.8); c.rect(0, 0, self.width, self.height)
        if self.coche:
            c.setLineWidth(1.3); c.line(.6*mm, .6*mm, 3*mm, 3*mm); c.line(.6*mm, 3*mm, 3*mm, .6*mm)


def _gravure(g, K):
    """Ligne Gravure : Non / Oui (+ texte à graver) puis procédé Machine / Laser.
    g = {"oui": bool, "texte": "...", "procede": "Machine" | "Laser"} ; None = cases vides (à remplir à la main)."""
    oui = bool(g.get('oui')) if isinstance(g, dict) else (bool(g) if g is not None else None)
    txt = (g.get('texte') or g.get('precision') or '').strip() if isinstance(g, dict) else ''
    pro = (g.get('procede') or '').strip().lower() if isinstance(g, dict) else ''
    rens = g is not None
    row = [Paragraph('Gravure :', B), Case(rens and oui is False), Paragraph('Non', N), Case(bool(oui)), Paragraph('Oui', N),
           Paragraph(f'<b>{rl(txt)}</b>' if oui and txt else ('' if rens else '<font color="#6B6B6B">À graver : ……………………………</font>'), N),
           Paragraph('Procédé :', B), Case(bool(oui) and pro.startswith('mach')), Paragraph('Machine', N),
           Case(bool(oui) and pro.startswith('las')), Paragraph('Laser', N)]
    t = Table([row], colWidths=[17*mm, 5*mm, 9*mm, 5*mm, 9*mm, 72*mm, 17*mm, 5*mm, 16*mm, 5*mm, 22*mm])
    t.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('LEFTPADDING', (0, 0), (-1, -1), 2),
                           ('RIGHTPADDING', (0, 0), (-1, -1), 2), ('TOPPADDING', (0, 0), (-1, -1), 5),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
                           ('BOX', (0, 0), (-1, -1), 1.2 if oui else .8, K if oui else TRAIT)]))
    return t


def _autres(ap):
    """Ligne « Autres pièces de la commande » (25/11/2026) : Aucune / KTE / Sous-traitance (KTE + SST possibles ensemble).
    ap = {"aucune": bool, "kte": bool, "sst": bool} ; None = cases vides (à cocher à la main)."""
    ap = ap if isinstance(ap, dict) else {}
    kte, sst = bool(ap.get('kte')), bool(ap.get('sst'))
    aucune = bool(ap.get('aucune')) and not (kte or sst)
    row = [Paragraph('Autres pièces de la commande :', B), Case(aucune), Paragraph('Aucune', N),
           Case(kte), Paragraph('KTE', N), Case(sst), Paragraph('Sous-traitance', N), '']
    t = Table([row], colWidths=[50*mm, 5*mm, 17*mm, 5*mm, 13*mm, 5*mm, 27*mm, 60*mm])
    t.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('LEFTPADDING', (0, 0), (-1, -1), 2),
                           ('RIGHTPADDING', (0, 0), (-1, -1), 2), ('TOPPADDING', (0, 0), (-1, -1), 5),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 5), ('BOX', (0, 0), (-1, -1), .8, TRAIT)]))
    return t


def _rouge(d): return Paragraph(f'<font color="#B0002A" size="15"><b>{d}</b></font>', N)
def _noir(d): return Paragraph(f'<font size="15"><b>{d}</b></font>', N)


class Trait(Flowable):
    """Trait à remplir à la main (colonne Constaté de la Procédure Bride)."""
    def __init__(self, w=26*mm): super().__init__(); self.width, self.height = w, 6*mm
    def draw(self):
        c = self.canv; c.setStrokeColor(colors.HexColor('#7A7A7A')); c.setLineWidth(.6); c.line(0, 1, self.width, 1)


class Repere(Flowable):
    """Page réservée à un plan bullé (verso de la Procédure Bride de la même référence) : retient son n° de page."""
    def __init__(self, cle, reg): super().__init__(); self.cle, self.reg, self.width, self.height = cle, reg, 0, 0
    def draw(self): self.reg[self.cle] = self.canv.getPageNumber()


def _pages_pdf(v):
    import pymupdf
    with pymupdf.open(v) as d:
        return d.page_count


def nb_controle(n):
    """Contrôle dimensionnel des brides : 10 % des pièces, au minimum 5 (toutes jusqu'à 5 pièces)."""
    n = int(n or 0)
    return n if n <= 5 else max(5, math.ceil(n / 10))


def _ref_plan(l):
    """N° de plan de la bride : « ART17886 » lu dans la réf. puis la désignation, sinon la réf. sans « Réf. »."""
    m = re.search(r'\b(ART\d+)\b', f"{l.get('ref', '')} {l.get('designation', '')}")
    if m:
        return m.group(1)
    return re.sub(r'^\s*Réf\.?\s*', '', l.get('ref', '') or '').strip()


def _design_courte(d):
    """Désignation sans « – plan ART… » (le n° de plan est déjà écrit au-dessus)."""
    return re.sub(r'\s*[–—-]\s*plan\s+\S+\s*$', '', d or '').strip()


def procedure_bride(a, f, l, logo, K=None, verso=False):
    """Page « Procédure Bride » d'une référence (07/12/2026, modèle validé sur D265191).
    En-têtes de colonnes sur fond de la couleur du métier (vert Tournage), retours à la ligne dans les consignes (07/12/2026)."""
    pb = f.get('procedure_bride'); pb = pb if isinstance(pb, dict) else {}
    n = int(l['qte']); nc = nb_controle(n); bruts = l.get('bruts') or pb.get('bruts') or ''
    G = K or colors.HexColor(COUL['Tournage'])
    S = st(fontSize=9.5, leading=11.8); SB = st(fontName=FB, fontSize=11.5, leading=14)
    GR = st(fontSize=9, leading=11, textColor=GRIS); TH = st(fontName=FB, fontSize=14, leading=17)
    def cons(titre, texte):
        return [Paragraph(titre, SB), Spacer(1, 1.2*mm), Paragraph(texte, S)]
    def coche(txt):
        t = Table([[Case(False), Paragraph(txt, S)]], colWidths=[5*mm, 33*mm])
        t.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('LEFTPADDING', (0, 0), (-1, -1), 0),
                               ('TOPPADDING', (0, 0), (-1, -1), 1), ('BOTTOMPADDING', (0, 0), (-1, -1), 1)]))
        return t
    def const(*lib):
        out = []
        for i, x in enumerate(lib):
            out += ([Spacer(1, 3*mm)] if i else []) + [Paragraph(x, S), Trait()]
        return out
    rc = f"RC_{a['affaire']}.xlsx"
    th2 = [Paragraph(f'{nc} pièces' if nc > 1 else '1 pièce', TH),
           Paragraph('toutes' if nc == n and n <= 5 else (f'dont n° 1 et n° {n}' if n > 1 else ''), S),
           Spacer(1, 2*mm), coche('RC rempli')]
    rows = [
        [Paragraph(x, st(fontName=FB, textColor=colors.white, alignment=1, fontSize=10.5 if len(x) < 12 else 9,
                         leading=12 if len(x) < 12 else 10.5))
         for x in ['N°', 'Consigne', 'Théorique', 'Constaté', 'Initiales<br/>opérateur']],
        ['1', cons('Réception des bruts', 'Compter les bruts reçus avant usinage. La quantité annoncée par le client est '
                   'notée par <b>Arnaud ou le référent</b>.<br/>Écart → prévenir le référent avant de lancer la série.'),
         [Paragraph('Qté annoncée par le client :', GR), Spacer(1, 2*mm), Trait(24*mm), Spacer(1, 2*mm),
          Paragraph(rl(bruts), GR)], const('Bruts comptés :'), ''],
        ['2', cons('Contrôle dimensionnel – 10 %', 'Contrôler 10 % des pièces, <b>au minimum 5</b> (toutes jusqu\'à 5 '
                   'pièces), <b>dont la première et la dernière</b>. Contrôle à <b>100 % des cotes</b> du plan.<br/><b>Étiqueter '
                   'chaque pièce contrôlée avec son n°</b> (ordre d\'usinage) et reporter ce n° dans le RC Excel '
                   f'<b>{rc}</b>.'),
         th2, const('Pièces contrôlées :', 'Non conformes :'), ''],
        ['3', cons('Contrôle visuel – 100 %', 'Contrôler toutes les pièces <b>pendant la production</b> si elle est '
                   'manuelle, ou <b>au déchargement du loader</b>.<br/><font color="#6B6B6B">Aucune bavure, rayure ni copeau '
                   'accepté.</font>'),
         [Paragraph(f'{n} pièces' if n > 1 else '1 pièce', TH), Paragraph('sans défaut', S)],
         const('Pièces conformes :', 'Pièces écartées :'), ''],
        ['4', cons('Comptage, huilage et emballage', 'Compter les pièces bonnes, les huiler, les <b>emballer proprement '
                   'et bien caler les brides</b>.<br/><b>Bien séparer les références</b> en cas de livraison multiple.<br/>'
                   'Indiquer les pièces HS (ratées à l\'usinage) et les bruts rendus non usinés.'),
         [Paragraph(f'{n} pièces' if n > 1 else '1 pièce', TH), Paragraph('bonnes à livrer', S), Spacer(1, 1.5*mm),
          coche('Huilées'), coche('Bien emballées'), Spacer(1, 1.5*mm),
          Paragraph('Bruts reçus = bonnes + HS + bruts rendus', GR)],
         const('Pièces bonnes :', 'Pièces HS :', 'Bruts rendus :'), ''],
        ['5', cons('Retour au référent', 'Rendre ce document complété au référent pour l\'édition du BL.'), '',
         [Spacer(1, 1*mm), Paragraph('Rendu le : ________', S)], ''],
    ]
    rows = [[Paragraph(r[0], st(fontName=FB, fontSize=16, leading=19, alignment=1)) if i else r[0]] + r[1:]
            for i, r in enumerate(rows)]
    t = Table(rows, colWidths=[11*mm, 76*mm, 38*mm, 38*mm, 19*mm], repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), G), ('GRID', (0, 0), (-1, -1), .5, TRAIT),
                           ('VALIGN', (0, 0), (-1, 0), 'MIDDLE'), ('VALIGN', (0, 1), (0, -1), 'MIDDLE'),
                           ('VALIGN', (1, 1), (-1, -1), 'TOP'), ('TOPPADDING', (0, 1), (-1, -1), 5),
                           ('BOTTOMPADDING', (0, 1), (-1, -1), 6), ('LEFTPADDING', (0, 0), (-1, -1), 5)]))
    v = os.path.join(a.get('vignettes', ''), l.get('vignette', ''))
    img = Image(v, 44*mm, 44*mm) if l.get('vignette') and os.path.exists(v) else ''
    L = st(fontSize=10.5, leading=13); V = st(fontName=FB, fontSize=14, leading=17)
    info = Table([[Paragraph('Référence', L), [Paragraph(rl(_ref_plan(l)), V),
                                               Paragraph(rl(_design_courte(l['designation'])), st(fontName=FB, fontSize=10.5, leading=13))]],
                  [Paragraph('Qté commandée', L), Paragraph(f'{n} pièces' if n > 1 else '1 pièce', st(fontName=FB, fontSize=24, leading=28))],
                  [Paragraph('Expédition client', L), Paragraph(rl(a['expedition']), V)],
                  [Paragraph('Référent', L), Paragraph(_initiales(a.get('referent', '')), V)]],
                 colWidths=[40*mm, 89*mm], rowHeights=[13*mm, 13*mm, 10*mm, 10*mm])
    info.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, -2), .5, TRAIT), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
    box = Table([[img, info]], colWidths=[50*mm, 132*mm])
    box.setStyle(TableStyle([('BOX', (0, 0), (-1, -1), .6, TRAIT), ('LINEAFTER', (0, 0), (0, 0), .5, TRAIT),
                             ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('ALIGN', (0, 0), (0, 0), 'CENTER')]))
    e = 3*mm if verso else 5*mm   # mention « Plan de contrôle au verso » : espacements resserrés pour tenir sur la page
    return [_haut(a, logo, 'Procédure Bride', GRIS), Spacer(1, e), box, Spacer(1, e), t, Spacer(1, e),
            CadreObs(hmax=20*mm, hmin=10*mm, reserve=7*mm if verso else 0)] + ([Spacer(1, 1.5*mm), Paragraph('Plan de contrôle au verso →',
            st(fontName=FB, fontSize=12, leading=14, alignment=2))] if verso else [])


def fabrication(a, f, logo, out):
    m = f['metier']; K = colors.HexColor(COUL[m]); appro = m != 'Contrôle'
    info = _info([('Délai atelier', _rouge(a['delai_atelier'])), ('Expédition client', _noir(a['expedition'])),
                  ], ref=_initiales(a.get('referent', '')))
    H = st(fontName=FB, textColor=colors.white)
    rows = [[Paragraph(x, H) for x in ['Visuel', 'Rep.', 'Désignation / réf.', 'Qté', 'Matière', 'Traitement', 'Dimensions finies']]]
    tot = 0
    for l in f['lignes']:
        tot += l['qte']
        v = os.path.join(a.get('vignettes', ''), l.get('vignette', ''))
        rows.append([Image(v, 24*mm, 24*mm) if l.get('vignette') and os.path.exists(v) else '',
                     Paragraph(str(l['rep']), N), [Paragraph(rl(l['designation']), B), Paragraph(rl(l.get('ref', '')), P)],
                     Paragraph(f"<b>{l['qte']}</b>", N), Paragraph(rl(l.get('matiere', '')), P),
                     Paragraph(rl(l.get('traitement', '—')), P), Paragraph(rl(l.get('dimensions', '')), P)])
    rows.append(['', '', Paragraph('Total pièces', B), Paragraph(f'<b>{tot}</b>', N), '', '', ''])
    t = Table(rows, colWidths=[27*mm, 12*mm, 52*mm, 12*mm, 27*mm, 24*mm, 28*mm], repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), K), ('GRID', (0, 0), (-1, -1), .5, TRAIT),
                           ('BACKGROUND', (0, -1), (-1, -1), FOND), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                           ('ALIGN', (0, 1), (0, -2), 'CENTER'), ('TOPPADDING', (0, 1), (-1, -2), 3),
                           ('BOTTOMPADDING', (0, 1), (-1, -2), 3)]))
    ob = list(f.get('observations') or [])
    if (f.get('rc') or a.get('_rc')) and m != 'Achats' and not any(str(o).startswith('RC à compléter') for o in ob):
        ob.insert(0, RC_OBS)
    obs = _observations(ob)
    base = a.get('_json_dir', '.')
    versos = [x if os.path.isabs(x) else os.path.join(base, x) for x in (f.get('plans_verso') or [])]
    versos = [x for x in versos if os.path.exists(x)]
    # Procédure Bride + plans bullés (07/12/2026) : le plan d'une référence est imprimé au dos de SA Procédure Bride
    plan_de, reg = {}, {}
    if f.get('procedure_bride') and m != 'Achats':
        for k, l in enumerate(f['lignes']):
            if l.get('procedure') is False:
                continue
            r = _ref_plan(l)
            pl = [x for x in versos if r and re.search(rf'(^|[_\W]){re.escape(r)}([_\W]|$)', os.path.splitext(os.path.basename(x))[0])]
            if pl:
                plan_de[k] = pl
        pris = {x for pl in plan_de.values() for x in pl}
        versos = [x for x in versos if x not in pris]
    nf = [0]
    if plan_de:   # nombre de pages de la fiche seule, pour que chaque Procédure Bride tombe au recto
        import io, copy as _c0
        d0 = _doc(io.BytesIO(), 't', appro)
        d0.build([_haut(a, logo, m, K), Spacer(1, 6*mm), _c0.deepcopy(info), Spacer(1, 4*mm), _autres(f.get('autres_pieces')),
                  Spacer(1, 3*mm), _gravure(f.get('gravure'), K), Spacer(1, 5*mm), _c0.deepcopy(t), Spacer(1, 4*mm),
                  _c0.deepcopy(obs)] + ([Spacer(1, 2*mm), Paragraph('x', st(fontName=FB, fontSize=12, leading=14))] if versos else []))
        nf[0] = d0.page
    mention = [Spacer(1, 2*mm), Paragraph('Plan de contrôle au verso →' if versos else '',
                                          st(fontName=FB, fontSize=12, leading=14, alignment=2))] if versos else []
    def story():
        import copy as _c
        return [_haut(a, logo, m, K), Spacer(1, 6*mm), _c.deepcopy(info), Spacer(1, 4*mm), _autres(f.get('autres_pieces')),
                Spacer(1, 3*mm), _gravure(f.get('gravure'), K),
                Spacer(1, 5*mm), _c.deepcopy(t), Spacer(1, 4*mm), _c.deepcopy(obs)] + _c.deepcopy(mention) + proc()
    def proc():
        if not f.get('procedure_bride') or m == 'Achats':
            return []
        out_ = []
        if plan_de and nf[0] % 2:
            out_ += [PageBreak(), Spacer(1, 1)]          # page blanche : la 1re Procédure Bride commence au recto
        for k, l in enumerate(f['lignes']):
            if l.get('procedure') is False:
                continue
            pl = plan_de.get(k, [])
            out_ += [PageBreak()] + procedure_bride(a, f, l, logo, K, verso=bool(pl))
            npg = 0
            for v in pl:
                for i in range(_pages_pdf(v)):
                    out_ += [PageBreak(), Repere((v, i), reg)]; npg += 1
            if plan_de and npg % 2 == 0:
                out_ += [PageBreak(), Spacer(1, 1)]      # recto-verso : la Procédure suivante reste au recto
        return out_
    _construire(out, f"Fiche atelier {m} {a['affaire']}", story, a['affaire'], appro, K, versos, places=reg)


def achats(a, f, logo, out):
    K = colors.HexColor(COUL['Achats'])
    info = _info([('Réception au plus tard', _rouge(f['reception'])), ('Délai atelier', Paragraph(a['delai_atelier'], B)),
                  ('Expédition client', _noir(a['expedition'])),
                  ('Référent achat', Paragraph(f.get('referent_achat', a['referent']), N))])
    H = st(fontName=FB, textColor=colors.white, fontSize=9.5, leading=11)
    rows = [[Paragraph(x, H) for x in ['Rep.', 'Désignation', 'Réf. fournisseur', 'Fournisseur', 'Dimensions', 'Qté', 'Pour',
                                       'Commandé le', 'Reçu le']]]
    tot = 0
    for l in f['lignes']:
        tot += l['qte']
        rows.append([Paragraph(str(l['rep']), N), Paragraph(rl(l['designation']), B), Paragraph(rl(l.get('ref', '—')), N),
                     Paragraph(l.get('fournisseur', ''), P), Paragraph(l.get('dimensions', ''), P),
                     Paragraph(f"<b>{l['qte']}</b>", N), Paragraph(l.get('pour', ''), P), '', ''])
    rows.append(['', Paragraph('Total articles', B), '', '', '', Paragraph(f'<b>{tot}</b>', N), '', '', ''])
    t = Table(rows, colWidths=[11*mm, 25*mm, 21*mm, 21*mm, 24*mm, 10*mm, 26*mm, 22*mm, 22*mm], repeatRows=1)
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), K), ('GRID', (0, 0), (-1, -1), .5, TRAIT),
                           ('BACKGROUND', (0, -1), (-1, -1), FOND), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                           ('TOPPADDING', (0, 1), (-1, -2), 7), ('BOTTOMPADDING', (0, 1), (-1, -2), 7)]))
    obs = _observations(f.get('observations'))
    def story():
        import copy as _c
        return [_haut(a, logo, 'Éléments standards', K), Spacer(1, 6*mm), _c.deepcopy(info),
                Spacer(1, 7*mm), _c.deepcopy(t), Spacer(1, 6*mm), _c.deepcopy(obs)]
    _construire(out, f"Fiche d'achats standards {a['affaire']}", story, a['affaire'])


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    a = json.load(open(sys.argv[1], encoding='utf-8')); logo = sys.argv[2]; dos = sys.argv[3]
    a['_rc'] = rc_present(a, sys.argv[1]); a['_json_dir'] = os.path.dirname(os.path.abspath(sys.argv[1]))
    os.makedirs(dos, exist_ok=True)
    for f in a['fiches']:
        # JSON écrits par Akteev : délais / référent parfois dans la fiche plutôt qu'au niveau de l'affaire
        a = {**a, **{k: f[k] for k in ('delai_atelier', 'expedition', 'referent', 'client') if f.get(k) and not a.get(k)}}
        if f['metier'] == 'Achats':
            out = os.path.join(dos, f"FA_{a['affaire']}_Achats_standards.pdf"); achats(a, f, logo, out)
        else:
            out = os.path.join(dos, f"FA_{a['affaire']}_{f['metier'].replace(' ', '_').replace('ô', 'o')}.pdf"); fabrication(a, f, logo, out)
        print(out)


if __name__ == '__main__':
    main()
