use anchor_lang::{
    error::ErrorCode,
    prelude::{ProgramError, Pubkey},
};

#[test]
fn accepts_declared_identity() {
    assert_ne!(azcade::ID, Pubkey::default());
    assert!(azcade::check_id(&azcade::ID));
}

#[test]
fn rejects_wrong_identity_before_dispatch() {
    let wrong_id = Pubkey::default();
    assert!(!azcade::check_id(&wrong_id));
    assert_eq!(
        azcade::entry(&wrong_id, &[], &[]),
        Err(ProgramError::Custom(
            ErrorCode::DeclaredProgramIdMismatch.into()
        ))
    );
}

#[test]
fn rejects_unknown_instruction() {
    assert_eq!(
        azcade::entry(&azcade::ID, &[], &[0; 8]),
        Err(ProgramError::Custom(
            ErrorCode::InstructionFallbackNotFound.into()
        ))
    );
}
