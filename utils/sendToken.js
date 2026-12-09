// Issues a JWT for the user: sets it as an httpOnly cookie and also returns it in the body
const sendToken = (user, statusCode, res) => {
    const token = user.getJWTToken();
    const cookieDays = Number(process.env.COOKIE_EXPIRE) || 7;

    res.status(statusCode)
        .cookie('token', token, {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            maxAge: cookieDays * 24 * 60 * 60 * 1000,
        })
        .json({
            success: true,
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
};

module.exports = sendToken;
