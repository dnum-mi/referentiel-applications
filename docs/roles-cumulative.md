# Cumul des permissions applicatives — #3483

La résolution réunit les permissions de toutes les affectations sur une
application, puis celles du rôle global projeté dans son périmètre. Chaque
permission apparaît une seule fois dans la réponse. Les permissions
individuelles restent une source indépendante lors des contrôles effectifs.

Aucun cache n’est conservé entre requêtes : retirer une affectation recalcule
les droits à la prochaine lecture. Un droit commun à une autre affectation
reste disponible. La déduplication intervient avant le filtrage des sessions
rétrogradées et ne relève pas leurs plafonds. Le même traitement s’applique
aux matrices historiques et aux droits hérités des rôles après #3482.
