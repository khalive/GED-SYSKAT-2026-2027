from rest_framework.permissions import BasePermission


class RoleLot2ActeurRequis(BasePermission):
    """Limite chaque action de numérisation à l'espace Lot 2 prévu."""

    roles_par_action = {
        "create": "operateur",
        "importer": "operateur",
        "changer_statut": "operateur",
        "archiver": "archiviste",
        "relancer": "operateur",
    }
    roles_visibles = {"operateur", "controleur", "archiviste"}

    def has_permission(self, request, view):
        utilisateur = request.user
        if (
            not utilisateur
            or not utilisateur.is_authenticated
            or utilisateur.is_superuser
            or utilisateur.a_role("administrateur")
            or utilisateur.type_utilisateur == "administrateur"
        ):
            return False
        role_requis = getattr(view, "lot2_role_requis", None) or self.roles_par_action.get(
            getattr(view, "action", "")
        )
        return utilisateur.type_utilisateur in (
            {role_requis} if role_requis else self.roles_visibles
        )
