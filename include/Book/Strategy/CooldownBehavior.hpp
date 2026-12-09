#include <Book/StrategyClass.hpp>


class BasicCooldownBehavior : public ICooldownBehavior
{
public:
    BasicCooldownBehavior(float cooldownTime) : ICooldownBehavior(cooldownTime) {}

    void update(const sf::Time& dt) override {
        if (currentCooldown < cooldownTime) {
            currentCooldown += dt.asSeconds();
        }
    }
    std::unique_ptr<ICooldownBehavior> clone() const override {
        return std::make_unique<BasicCooldownBehavior>(*this);
    }
};