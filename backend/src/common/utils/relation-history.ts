// Les entrées historiques de relation ne portent pas l'identifiant de la
// seconde fiche. Pour un administrateur restreint, conserver l'action sans
// divulguer un ancien libellé dont la visibilité n'est plus vérifiable.
export function scopedHistoryText(text: string | null): string | null {
  const action =
    /^(Création|Modification|Suppression) de la relation avec /.exec(
      text ?? "",
    );
  return action ? `${action[1]} de la relation` : text;
}
