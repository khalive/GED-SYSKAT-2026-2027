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
