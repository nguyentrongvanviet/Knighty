#include<Book/Strategy/WeaponBehavior.hpp>
#include<Control/Raycaster.hpp>
void laserGunBehavior::activate(Weapon2& self, Entity* target) {
    // Get the spawn position of the laser gun
    sf::Vector2f SpawnPosition = self.GetProjectileSpawnPosition();
    
    // Get the target position
    float posX = self.getStat("TargetPosX");
    float posY = self.getStat("TargetPosY");
    
    // Calculate the direction vector towards the target
    sf::Vector2f direction = sf::Vector2f(posX, posY) - SpawnPosition;
    Raycaster raycaster(Worldmap);
    RaycastHit raycast = raycaster.cast(SpawnPosition, direction, 2000.0f); // Cast a ray from the spawn position towards the target
    auto proj = new Projectile2(
            "Aim Target",
            0.5f, // as seconds represent life time of the projectile
            target->position,
            Worldmap,
            "Media/Assets/Projectiles/Laser.png", // Path to the projectile texture
            std::make_unique<LaserAimMovement>(0.0f, SpawnPosition, raycast.position, Worldmap), // Laser beam movement strategy
            nullptr
        );
        std::unique_ptr<MovingAnimation> animation = std::make_unique<laserAimAnimation>
        (
            SpawnPosition, 
            raycast.position, 
            sf::Vector2f(0.5f, 0.5f), 
            proj->position  
        );
        proj->setMovingAnimation(std::move(animation));
        proj->type = self.ProjectileTypeTransform(target); // Transform the projectile type based on the target type
        proj->update(sf::seconds(0));
        Worldmap->pushEntity(proj);
}