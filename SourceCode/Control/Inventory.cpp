#include <Book/Inventory.hpp>

void Inventory::addWeapon(std::shared_ptr<Weapon2> weapon) {
    if (weapons.size() < MaxWeapon) {
        weapons.push_back(weapon);
        CurrentWeaponIndex = weapons.size() - 1; // Set the current weapon to the newly added one
    }
}

void Inventory::addWeapon(std::shared_ptr<Weapon2> weapon, Entity *owner) {
    if (weapons.size() < MaxWeapon) {
        weapon->switchHold(true, owner); // Set the weapon to be held by the owner
        weapons.push_back(std::move(weapon));
        CurrentWeaponIndex = weapons.size() - 1; // Set the current weapon to the newly added one
    }
}


void Inventory::removeWeapon(std::shared_ptr<Weapon2> weapon) {
    auto it = std::find(weapons.begin(), weapons.end(), weapon);
    if (it != weapons.end()) {
        weapon->switchHold(false);
        weapons.erase(it);
        CurrentWeaponIndex = std::max(0, CurrentWeaponIndex - 1); // Adjust index if necessary
    }
}



void Inventory::activateWeapon(Entity* target) {
    if (CurrentWeaponIndex < weapons.size()) {
        weapons[CurrentWeaponIndex]->activate(target);
    }
}

void Inventory::activateSkill(Entity*) {
}

void Inventory::SwitchWeapon() {
    if (weapons.empty()) {
        return;
    }
    CurrentWeaponIndex = (CurrentWeaponIndex + 1) % weapons.size();
}

void Inventory::SwitchRandomWeapon() {
    if (weapons.empty()) {
        return;
    }
    int newIndex;
    do {
        newIndex = rand() % weapons.size();
    } while (newIndex == CurrentWeaponIndex && weapons.size() > 1); // Ensure a different weapon is selected
    CurrentWeaponIndex = newIndex;
}

std::shared_ptr<Weapon2> Inventory::getCurrentWeapon() const {
    if (CurrentWeaponIndex < weapons.size()) {
        return weapons[CurrentWeaponIndex];
    } else {
        return nullptr;
    }
}

std::string Inventory::getCurrentWeaponName() const {
    auto currentWeapon = getCurrentWeapon();
    if (currentWeapon) {
        return currentWeapon->name;
    } else {
        return "No weapon selected";
    }
}

void Inventory::update(sf::Time dt) {
    for(auto& weapon : weapons) {
        weapon->update(dt); // Update each weapon in the inventory
    }
}

void Inventory::draw(sf::RenderTarget& target, sf::RenderStates states) const {
    std::shared_ptr<Weapon2> currentWeapon = getCurrentWeapon();
    if (currentWeapon) {
        currentWeapon->draw(target, states); 
    }
}

void Inventory::shoot(Entity* shooter, Entity* target) 
{
    std::shared_ptr<Weapon2> currentWeapon = getCurrentWeapon();
    if (currentWeapon) {
        currentWeapon->setStat("TargetPosX", target->getPosition().x);
        currentWeapon->setStat("TargetPosY", target->getPosition().y);
        
        currentWeapon->activate(shooter);
    } 
}

void Inventory::AimAt(sf::Vector2f position)
{
    std::shared_ptr<Weapon2> currentWeapon = getCurrentWeapon();
    if (currentWeapon) {
        currentWeapon->setStat("TargetPosX", position.x);
        currentWeapon->setStat("TargetPosY", position.y);
    } 
}

void Inventory::removeCurrentWeapon() {
    if (CurrentWeaponIndex < weapons.size()) {
        auto weaponToRemove = getCurrentWeapon();
        removeWeapon(weaponToRemove);
    }
}