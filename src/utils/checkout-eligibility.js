const restrictedCategory = /\b(?:firearms?|weapons?|ammunition|explosives?)\b/i;
const restrictedListing = /\b(?:firearms?|handguns?|pistols?|revolvers?|shotguns?|rifles?|ammunition|silencers?|kalashnikovs?|ak[\s._-]*(?:47|74|m)|ar[\s._-]*15|assault[\s-]+(?:guns?|weapons?)|(?:guns?|weapon)[\s-]+parts?)\b/i;
const gun = /\bguns?\b/i;
const nonWeaponGun = /\b(?:blow|caulk(?:ing)?|glue|grease|heat|massage|paint|spray|staple|tattoo|water)[\s-]+guns?\b/gi;

export function isCheckoutAvailable(product) {
  const category = [product.category_name, product.category_slug].join(" ");
  const listing = [product.name, product.description, product.brand].join(" ").normalize("NFKC");
  return !restrictedCategory.test(category) &&
    !restrictedListing.test(listing) &&
    !gun.test(listing.replace(nonWeaponGun, ""));
}
