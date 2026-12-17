use anchor_lang::prelude::Pubkey;

#[test]
fn accepts_declared_identity() {
    assert_ne!(azcade::ID, Pubkey::default());
    assert!(azcade::check_id(&azcade::ID));
}

#[test]
fn rejects_unrelated_identity() {
    assert!(!azcade::check_id(&Pubkey::default()));
}
