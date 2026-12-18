"""Générateur minimal de PDF officiel valide (sans dépendance externe)."""

from __future__ import annotations


def _echapper_pdf(texte: str) -> str:
    """Échappe les caractères spéciaux PDF et normalise en Latin-1."""
    propre = (
        str(texte or "")
        .replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
    )
    return propre.encode("latin-1", errors="replace").decode("latin-1")


def est_pdf_valide_bytes(contenu: bytes) -> bool:
    """Vérifie qu'un flux d'octets correspond à un PDF complet et exploitable."""
    return (
        bool(contenu)
        and contenu.startswith(b"%PDF-")
        and b"%%EOF" in contenu
        and len(contenu) >= 100
    )


def construire_pdf_officiel(document) -> bytes:
    """Construit un document PDF 1.4 valide contenant les mentions officielles."""
    demande = document.demande
    demandeur = demande.demandeur
    nom = demandeur.utilisateur.get_full_name() or demandeur.utilisateur.username
    statut_signature = "Signe par la Direction" if document.signe else "En attente de signature"
    date_gen = (
        document.date_generation.strftime("%d/%m/%Y %H:%M")
        if document.date_generation
        else "-"
    )

    lignes = [
        ("Ecole Nationale de Gestion (Mauritanie)", 15, 760),
        ("Document officiel delivre par la GED", 12, 735),
        (f"Numero officiel : {document.numero_officiel}", 11, 695),
        (f"Demande : {demande.numero_demande}", 11, 675),
        (f"Type de demande : {demande.get_type_demande_display()}", 11, 655),
        (f"Beneficiaire : {nom} (Matricule : {demandeur.matricule})", 11, 635),
        (f"Filiere : {demandeur.filiere} - Promotion {demandeur.annee_promotion}", 11, 615),
        (f"Date de generation : {date_gen}", 11, 595),
        (f"Statut : {statut_signature}", 11, 575),
        (f"Code de verification QR : {document.code_qr}", 10, 545),
    ]

    ops = ["BT"]
    for texte, taille, y in lignes:
        ops.append(f"/F1 {taille} Tf")
        ops.append(f"1 0 0 1 56 {y} Tm")
        ops.append(f"({_echapper_pdf(texte)}) Tj")
    ops.append("ET")
    flux = ("\n".join(ops) + "\n").encode("latin-1")

    objets = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(flux)} >>\nstream\n".encode("latin-1")
            + flux
            + b"endstream\nendobj\n"
        ),
    ]

    sortie = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objets:
        offsets.append(len(sortie))
        sortie.extend(obj)

    xref_pos = len(sortie)
    sortie.extend(f"xref\n0 {len(offsets)}\n".encode("latin-1"))
    sortie.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        sortie.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    sortie.extend(
        (
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("latin-1")
    )
    return bytes(sortie)
