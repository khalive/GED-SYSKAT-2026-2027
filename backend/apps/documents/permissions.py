from rest_framework.permissions import BasePermission


class PermissionMetierRequise(BasePermission):
    """Vérifie une permission métier définie dans le catalogue accounts."""

    def has_permission(self, request, view):
        utilisateur = request.user
        code = getattr(view, "permission_code", None)
        return bool(
            utilisateur
            and utilisateur.is_authenticated
            and code
            and utilisateur.a_permission(code)
        )


class RoleLot2Requis(BasePermission):
    """Réserve les décisions de statut et l'intégrité aux espaces du Lot 2."""

    actions_lot2 = {
        "changer_statut",
        "rejeter",
        "verifier_integrite",
        "desarchiver",
    }
    types_utilisateur_autorises = {"operateur", "controleur", "archiviste"}

    def has_permission(self, request, view):
        if getattr(view, "action", None) not in self.actions_lot2:
            return True
        utilisateur = request.user
        if getattr(view, "action", None) == "desarchiver":
            return bool(
                utilisateur
                and utilisateur.is_authenticated
                and not utilisateur.is_superuser
                and not utilisateur.a_role("administrateur")
                and utilisateur.type_utilisateur == "archiviste"
            )
        return bool(
            utilisateur
            and utilisateur.is_authenticated
            and not utilisateur.is_superuser
            and not utilisateur.a_role("administrateur")
            and utilisateur.type_utilisateur in self.types_utilisateur_autorises
        )
