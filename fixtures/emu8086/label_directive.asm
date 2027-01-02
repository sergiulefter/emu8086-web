; LABEL makes a plain label: the type changes nothing
org 100h
jmp start
t1 label byte
dw 1234h
t2 label word
db 1,2
t3 label dword
dw 1,2
t4 label near
mov cx, 1
t5 label far
mov cx, 2
t6 label qword
db 9
t7 label tbyte
db 9
db 9
t9 label foo
db 9
t10 LABEL BYTE
db 9
t11: label byte
db 9
db 9
start:
mov ax, t1
mov dx, t1
mov bx, offset t1
lea dx, t1
mov ax, t2
mov ax, t3
mov t1, 5
mov t2, 5
mov t3, 5
mov t1[1], 5
mov ax, word ptr t1
mov ax, t4
jmp t4
jmp t5
call t4
call t5
jmp t1
jmp t2
loop t4
mov ax, t2+2
ret
