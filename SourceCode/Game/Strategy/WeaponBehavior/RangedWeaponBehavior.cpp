#include<Book/Strategy/WeaponBehavior.hpp>
#include <Control/ProjectileLoader.hpp>
void RangedWeaponBehavior::activate(Weapon2& self, Entity* target){
        float posX = self.getStat("TargetPosX");
        float posY = self.getStat("TargetPosY");
        ProjectileLoader projectileLoader(Worldmap);
        // normalize the direction vector
        sf::Vector2f SpawnPosition = self.GetProjectileSpawnPosition();
        sf::Vector2f direction =  sf::Vector2f(posX, posY) - SpawnPosition;

        float offsetAngle = dist(rng); // Randomly offset the angle within the spread range
        float cosA = std::cos(offsetAngle * 3.14159265358979323846f / 180.0f); // Convert angle to radians
        float sinA = std::sin(offsetAngle * 3.14159265358979323846f / 180.0f); // Convert angle to radians
        sf::Vector2f RotatedDirection(
            direction.x * cosA - direction.y * sinA,
            direction.x * sinA + direction.y * cosA
        );
        float len = std::sqrt(RotatedDirection.x * RotatedDirection.x + RotatedDirection.y * RotatedDirection.y);
        float projectileSpeedX = projectileSpeed * (RotatedDirection.x / len),
              projectileSpeedY = projectileSpeed * (RotatedDirection.y / len);
        Projectile2 *proj = nullptr;
        try{
            proj = projectileLoader.LoadProjectile(ProjectileName, SpawnPosition, sf::Vector2f(projectileSpeedX + SpawnPosition.x, projectileSpeedY + SpawnPosition.y));
        } catch (const std::exception&) {
            return; // Exit if projectile creation fails
        }
        proj->position = SpawnPosition; // Set the projectile's position to the spawn position
        proj->type = self.ProjectileTypeTransform(target); // Transform the projectile type based on the target type
        proj->update(sf::seconds(0)); // Initialize the projectile's animation
        Worldmap->pushEntity(proj);
    }