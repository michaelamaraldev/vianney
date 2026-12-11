import argparse

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models.entities import Category, Department, User, UserRole
from app.models.enums import RoleEnum
from app.services.settings_service import ensure_default_settings

INITIAL_CATEGORIES: list[tuple[str, str, int]] = [
    ("Material Esportivo/Educativo", "Bolas, jogos educativos, livros, materiais esportivos e atividades pedagógicas", 10),
    ("Material de Artesanato", "Tintas, pincéis, papéis especiais, tecidos, colas e insumos para oficinas", 20),
    ("Material de Escritório", "Sulfite, canetas, pastas, cartuchos, cadernos e expediente administrativo", 30),
    ("Material de Limpeza", "Produtos de limpeza, descartáveis, higienização e conservação dos ambientes", 40),
    ("Material Alimentício", "Insumos de cozinha, embalagens, temperos e itens de apoio alimentar", 50),
    ("Utensílios de Cozinha", "Panelas, talheres, pratos, copos, potes e equipamentos de preparo", 60),
    ("Alimentos", "Gêneros alimentícios, hortifrúti, merenda e refeições para os atendidos", 70),
]

LEGACY_CATEGORY_NAMES: set[str] = {
    "Produto Alimentício",
    "Material Pedagógico",
    "Equipamento de Segurança",
    "Material de Limpeza e Higiene",
    "Manutenção e Outros",
}

INITIAL_DEPARTMENTS: list[str] = [
    "Pedagógico",
    "Cozinha e Alimentação",
    "Administrativo",
]


def _ensure_user(
    db: Session,
    *,
    username: str,
    full_name: str,
    password: str,
    roles: list[RoleEnum],
    department_id: int | None = None,
    must_change_password: bool = True,
) -> User:
    clean_username = username.strip().lower()
    user = db.query(User).filter(User.username == clean_username).first()
    if user is None:
        user = User(
            username=clean_username,
            full_name=full_name,
            password_hash=hash_password(password),
            department_id=department_id,
            must_change_password=must_change_password,
            is_active=True,
        )
        db.add(user)
        db.flush()

    existing_roles = {entry.role for entry in user.role_entries}
    for role in roles:
        if role.value not in existing_roles:
            db.add(UserRole(user_id=user.id, role=role.value))
    db.flush()
    return user


def run_seed(db: Session, *, with_demo_users: bool = False) -> dict[str, int]:
    ensure_default_settings(db)

    for name, description, sort_order in INITIAL_CATEGORIES:
        cat = db.query(Category).filter(Category.name == name).first()
        if cat is None:
            db.add(
                Category(
                    name=name,
                    description=description,
                    sort_order=sort_order,
                    is_active=True,
                )
            )

    legacy_categories = (
        db.query(Category).filter(Category.name.in_(LEGACY_CATEGORY_NAMES)).all()
    )
    for legacy_cat in legacy_categories:
        legacy_cat.is_active = False

    _ensure_user(
        db,
        username=settings.SEED_ADMIN_USERNAME,
        full_name="Administração Geral",
        password=settings.SEED_ADMIN_PASSWORD,
        roles=[
            RoleEnum.ADMIN,
            RoleEnum.SOLICITANTE,
            RoleEnum.APROVADOR,
            RoleEnum.COMPRADOR,
        ],
        department_id=None,
        must_change_password=True,
    )

    if with_demo_users:
        dept_map: dict[str, Department] = {}
        for dept_name in INITIAL_DEPARTMENTS:
            dept = db.query(Department).filter(Department.name == dept_name).first()
            if dept is None:
                dept = Department(name=dept_name, is_active=True)
                db.add(dept)
                db.flush()
            dept_map[dept_name] = dept

        _ensure_user(
            db,
            username="maria.silva",
            full_name="Maria Silva (Educadora)",
            password="123456",
            roles=[RoleEnum.SOLICITANTE],
            department_id=dept_map["Pedagógico"].id,
            must_change_password=False,
        )
        _ensure_user(
            db,
            username="carlos.coord",
            full_name="Carlos Souza (Coordenação / Financeiro)",
            password="123456",
            roles=[RoleEnum.SOLICITANTE, RoleEnum.APROVADOR],
            department_id=dept_map["Administrativo"].id,
            must_change_password=False,
        )
        _ensure_user(
            db,
            username="ana.compras",
            full_name="Ana Oliveira (Compras)",
            password="123456",
            roles=[RoleEnum.SOLICITANTE, RoleEnum.COMPRADOR],
            department_id=dept_map["Administrativo"].id,
            must_change_password=False,
        )

    db.commit()
    return {
        "categories": db.query(Category).count(),
        "departments": db.query(Department).count(),
        "users": db.query(User).count(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Popula dados iniciais do sistema Vianney.")
    parser.add_argument(
        "--with-demo-users",
        action="store_true",
        help="Cria usuarios de demonstracao prontos para testar cada perfil (senha: 123456).",
    )
    args = parser.parse_args()

    with SessionLocal() as db:
        summary = run_seed(db, with_demo_users=args.with_demo_users)
        print(f"Seed concluido com sucesso: {summary}")


if __name__ == "__main__":
    main()
